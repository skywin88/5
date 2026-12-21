"use client";

import { Clock, Save, Shield } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { SearchIcon, TrashIcon } from "@/components/ui/icons";
import { formatCount } from "@/lib/format";

import {
  AdminApiError,
  getMovieOverrides,
  getShortDramaSchedule,
  saveMovieOverride,
  updateShortDramaSchedule,
  type ShortDramaScheduleConfig,
} from "../shared/admin-api";
import {
  hasAdminPerm,
  type AdminAuthUser,
  type MovieOverride,
  type PageMeta,
} from "../shared/admin-types";
import {
  addShortDramaSource,
  crawlShortDramaSource,
  deleteShortDramaSource,
  getShortDramaAccessPolicy,
  listAdminShortDramas,
  listShortDramaSources,
  toggleShortDramaSource,
  updateShortDramaAccessPolicy,
  updateShortDramaSeriesAccessPolicy,
  updateShortDramaVisibility,
  type ShortDramaAccessMode,
  type ShortDramaAccessPolicy,
  type ShortDramaAccessRule,
  type ShortDramaAccessRulePair,
} from "../shared/cms-streaming-api";
import type { ShortDramaAdminItem, ShortDramaSourceView } from "../shared/cms-streaming-types";
import { useConfirmAction } from "../shared/useConfirmAction";

interface ShortDramasPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

const DEFAULT_SHORT_HOURS = [0, 6];
const SHORT_ALL_HOURS = Array.from({ length: 24 }, (_, idx) => idx);
const SHORT_INTERVAL_PRESETS = [60, 180, 360, 720];
const DEFAULT_ACCESS_POLICY: ShortDramaAccessPolicy = {
  normalMode: "FREE_FIRST_N",
  normalFreeEpisodes: 1,
  vipMode: "UNLOCK_ALL",
  vipFreeEpisodes: 0,
  seriesOverrides: {},
};

function formatRuleSummary(mode: ShortDramaAccessMode, freeEpisodes: number): string {
  if (mode === "UNLOCK_ALL") return "Mở full tập";
  if (mode === "LOCK_ALL") return "Khoá toàn bộ";
  const count = Math.max(0, freeEpisodes);
  return count <= 0 ? "Khoá toàn bộ" : `Mở ${count} tập đầu`;
}

type SeriesPresetKey = "inherit" | "unlock_all" | "lock_vip" | "custom";

function classifySeriesOverride(pair: ShortDramaAccessRulePair | undefined): SeriesPresetKey {
  if (!pair) return "inherit";
  if (pair.normal.mode === "UNLOCK_ALL" && pair.vip.mode === "UNLOCK_ALL") {
    return "unlock_all";
  }
  if (
    pair.normal.mode === "FREE_FIRST_N" &&
    pair.normal.freeEpisodes === 1 &&
    pair.vip.mode === "FREE_FIRST_N" &&
    pair.vip.freeEpisodes === 1
  ) {
    return "lock_vip";
  }
  return "custom";
}

function normalizeShortHours(hours: number[] | undefined): number[] {
  const clean = Array.from(
    new Set(
      (hours ?? [])
        .map((h) => Math.floor(Number(h)))
        .filter((h) => Number.isFinite(h) && h >= 0 && h <= 23),
    ),
  ).sort((a, b) => a - b);
  return clean.length > 0 ? clean : DEFAULT_SHORT_HOURS;
}

function formatShortHourList(hours: number[]): string {
  return hours.map((h) => `${String(h).padStart(2, "0")}:00`).join(", ");
}

export function ShortDramasPanel({ user, round, onNotify, onRefresh }: ShortDramasPanelProps) {
  const canCreate = hasAdminPerm(user, "movies", "create");
  const canEdit = hasAdminPerm(user, "movies", "edit");
  const canDelete = hasAdminPerm(user, "movies", "delete");

  const [sources, setSources] = useState<ShortDramaSourceView[]>([]);
  const [items, setItems] = useState<ShortDramaAdminItem[]>([]);
  const [overrideMap, setOverrideMap] = useState<Record<string, MovieOverride>>({});
  const [savingAspectKey, setSavingAspectKey] = useState<string | null>(null);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [auxError, setAuxError] = useState<string | null>(null);

  const [sourceName, setSourceName] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceCdn, setSourceCdn] = useState("");
  const [adding, setAdding] = useState(false);

  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [visibilityFilter, setVisibilityFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [reloadTick, setReloadTick] = useState(0);
  const [schedule, setSchedule] = useState<ShortDramaScheduleConfig>({
    autoSyncEnabled: true,
    scheduleMode: "fixed_hours",
    scheduleHours: DEFAULT_SHORT_HOURS,
    intervalMinutes: 360,
    timezone: "Asia/Ho_Chi_Minh",
  });
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [accessPolicy, setAccessPolicy] = useState<ShortDramaAccessPolicy>(DEFAULT_ACCESS_POLICY);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [savingSeriesPolicyKey, setSavingSeriesPolicyKey] = useState<string | null>(null);
  const [customPolicyTarget, setCustomPolicyTarget] = useState<{
    key: string;
    provider: string;
    slug: string;
    name: string;
    normal: ShortDramaAccessRule;
    vip: ShortDramaAccessRule;
  } | null>(null);

  const confirmDelete = useConfirmAction<string>();
  const confirmBulk = useConfirmAction<"hide_all" | "show_all">();

  const anyCrawling = sources.some((s) => s.crawling);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [srcs, listRes, overridesRes, schedRes, policyRes] = await Promise.all([
          listShortDramaSources(),
          listAdminShortDramas({
            q: appliedQuery,
            source: sourceFilter,
            visibility: visibilityFilter,
            page,
            size: 20,
          }),
          getMovieOverrides()
            .then((value) => ({ ok: true as const, value }))
            .catch((reason: unknown) => ({ ok: false as const, reason })),
          getShortDramaSchedule()
            .then((value) => ({ ok: true as const, value }))
            .catch((reason: unknown) => ({ ok: false as const, reason })),
          getShortDramaAccessPolicy()
            .then((value) => ({ ok: true as const, value }))
            .catch((reason: unknown) => ({ ok: false as const, reason })),
        ]);
        if (cancelled) return;
        setSources(srcs);
        setItems(listRes.items);
        setMeta(listRes.meta);
        const auxWarnings: string[] = [];
        if (schedRes.ok && schedRes.value) {
          const sched = schedRes.value;
          setSchedule({
            autoSyncEnabled: sched.autoSyncEnabled !== false,
            scheduleMode: sched.scheduleMode === "interval" ? "interval" : "fixed_hours",
            scheduleHours: normalizeShortHours(sched.scheduleHours),
            intervalMinutes: Math.max(60, Number(sched.intervalMinutes) || 720),
            timezone: sched.timezone || "Asia/Ho_Chi_Minh",
          });
        } else if (!schedRes.ok) {
          auxWarnings.push(
            schedRes.reason instanceof Error
              ? `Lịch quét: ${schedRes.reason.message}`
              : "Không tải được lịch quét Phim Ngắn.",
          );
        }
        const nextMap: Record<string, MovieOverride> = {};
        if (overridesRes.ok) {
          for (const ov of overridesRes.value) {
            nextMap[`${ov.provider}:${ov.slug}`] = ov;
          }
        } else {
          auxWarnings.push(
            overridesRes.reason instanceof Error
              ? `Ghi đè phim: ${overridesRes.reason.message}`
              : "Không tải được danh sách ghi đè phim.",
          );
        }
        setOverrideMap(nextMap);
        if (policyRes.ok && policyRes.value) {
          setAccessPolicy(policyRes.value);
        } else if (!policyRes.ok) {
          auxWarnings.push(
            policyRes.reason instanceof Error
              ? `Chính sách mở khoá: ${policyRes.reason.message}`
              : "Không tải được chính sách mở khoá Phim Ngắn.",
          );
        }
        setAuxError(auxWarnings.length > 0 ? auxWarnings.join(" · ") : null);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được kho Phim Ngắn.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [appliedQuery, page, reloadTick, round, sourceFilter, visibilityFilter]);

  useEffect(() => {
    if (!anyCrawling) return;
    const timer = window.setTimeout(() => {
      setReloadTick((t) => t + 1);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [anyCrawling, reloadTick]);

  const handleAddSource = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!canCreate || adding) return;
      if (!sourceName.trim() || !sourceUrl.trim()) {
        onNotify("err", "Vui lòng nhập tên nguồn và địa chỉ API.");
        return;
      }
      setAdding(true);
      try {
        const next = await addShortDramaSource({
          name: sourceName.trim(),
          baseUrl: sourceUrl.trim(),
          cdnImage: sourceCdn.trim(),
        });
        setSources(next);
        setSourceName("");
        setSourceUrl("");
        setSourceCdn("");
        broadcastLiveConfigSync();
        onNotify("ok", "Đã thêm nguồn mới và bắt đầu cào vào kho Phim Ngắn.");
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không thêm được nguồn.");
      } finally {
        setAdding(false);
      }
    },
    [adding, canCreate, onNotify, onRefresh, sourceCdn, sourceName, sourceUrl],
  );

  const handleCrawl = useCallback(
    async (src: ShortDramaSourceView) => {
      if (!canEdit) return;
      try {
        const next = await crawlShortDramaSource(src.id);
        setSources(next);
        onNotify(
          "ok",
          src.builtIn
            ? "Đang cập nhật phim mới cho kho Phim Ngắn..."
            : `Đang cào lại nguồn "${src.id}"...`,
        );
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không thể cập nhật nguồn.");
      }
    },
    [canEdit, onNotify],
  );

  const handleToggleSource = useCallback(
    async (src: ShortDramaSourceView) => {
      if (!canEdit) return;
      try {
        const next = await toggleShortDramaSource(src.id, !src.enabled);
        setSources(next);
        broadcastLiveConfigSync();
        onNotify("ok", `${!src.enabled ? "Đã bật" : "Đã tắt"} nguồn "${src.name}".`);
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không đổi được trạng thái nguồn.");
      }
    },
    [canEdit, onNotify, onRefresh],
  );

  const handleDeleteSource = useCallback(
    (src: ShortDramaSourceView) => {
      if (!canDelete) return;
      confirmDelete.armOrConfirm(src.id, async () => {
        try {
          const next = await deleteShortDramaSource(src.id);
          setSources(next);
          if (sourceFilter === src.id) setSourceFilter("all");
          broadcastLiveConfigSync();
          onNotify("ok", `Đã xoá nguồn "${src.name}" và toàn bộ phim của nguồn đó.`);
          onRefresh();
        } catch (err) {
          onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được nguồn.");
        }
      });
    },
    [canDelete, confirmDelete, onNotify, onRefresh, sourceFilter],
  );

  const aspectOptions = useMemo(
    () =>
      [
        { value: "auto", label: "Tự động" },
        { value: "vertical", label: "Dọc" },
        { value: "landscape", label: "Ngang" },
      ] as const,
    [],
  );

  const handleChangeViewAspect = useCallback(
    async (
      item: ShortDramaAdminItem,
      nextAspect: "auto" | "vertical" | "landscape",
    ) => {
      if (!canEdit) return;
      const key = `${item.movie.provider}:${item.movie.slug}`;
      if (savingAspectKey === key) return;
      setSavingAspectKey(key);
      const existing = overrideMap[key];
      try {
        const saved = await saveMovieOverride({
          provider: item.movie.provider,
          slug: item.movie.slug,
          // Giu nguyen co hidden cua movieOverrides, khong chep co an rieng cua ShortDrama sang.
          hidden: existing?.hidden ?? false,
          featured: existing?.featured ?? false,
          badge: existing?.badge ?? "",
          customTitle: existing?.customTitle ?? "",
          customPoster: existing?.customPoster ?? "",
          notice: existing?.notice ?? "",
          tmdbId: existing?.tmdbId,
          tmdbType: existing?.tmdbType,
          customTitleLogo: existing?.customTitleLogo,
          titleLogoMode: existing?.titleLogoMode,
          playerOverlayMode: existing?.playerOverlayMode,
          customBackupUrl: existing?.customBackupUrl,
          viewAspect: nextAspect,
        });
        setOverrideMap((prev) => ({ ...prev, [key]: { ...saved, viewAspect: nextAspect } }));
        broadcastLiveConfigSync();
        const label =
          nextAspect === "vertical"
            ? "Dọc (9:16)"
            : nextAspect === "landscape"
              ? "Ngang (16:9)"
              : "Tự động";
        onNotify("ok", `Đã đặt khung ${label} cho "${item.movie.name}".`);
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không cập nhật được tỷ lệ khung phim.",
        );
      } finally {
        setSavingAspectKey(null);
      }
    },
    [canEdit, onNotify, overrideMap, savingAspectKey],
  );

  const handleToggleMovie = useCallback(
    async (item: ShortDramaAdminItem) => {
      if (!canEdit) return;
      const nextHidden = !item.hidden;
      try {
        await updateShortDramaVisibility({
          provider: item.movie.provider,
          slug: item.movie.slug,
          hidden: nextHidden,
        });
        broadcastLiveConfigSync();
        onNotify("ok", `${nextHidden ? "Đã ẩn" : "Đã bật hiển thị"} "${item.movie.name}".`);
        setReloadTick((t) => t + 1);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không cập nhật được hiển thị.");
      }
    },
    [canEdit, onNotify],
  );

  const handleBulkVisibility = useCallback(
    (hidden: boolean) => {
      if (!canEdit) return;
      const actionKey = hidden ? "hide_all" : "show_all";
      confirmBulk.armOrConfirm(actionKey, async () => {
        try {
          const res = await updateShortDramaVisibility({
            provider: sourceFilter === "all" ? "" : sourceFilter,
            hidden,
            all: true,
          });
          broadcastLiveConfigSync();
          onNotify(
            "ok",
            `${hidden ? "Đã ẩn" : "Đã bật hiện"} ${formatCount(res.changed)} phim.`,
          );
          setReloadTick((t) => t + 1);
        } catch (err) {
          onNotify("err", err instanceof AdminApiError ? err.message : "Không cập nhật hàng loạt được.");
        }
      });
    },
    [canEdit, confirmBulk, onNotify, sourceFilter],
  );

  const handleSearch = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      setPage(1);
      setAppliedQuery(searchInput);
    },
    [searchInput],
  );

  const scheduleSummary = useMemo(() => {
    if (!schedule.autoSyncEnabled) {
      return "Đang TẮT (chỉ cào khi bấm thủ công)";
    }
    if (schedule.scheduleMode === "interval") {
      return `Mỗi ${schedule.intervalMinutes} phút`;
    }
    return `Lúc ${formatShortHourList(normalizeShortHours(schedule.scheduleHours))} (giờ VN)`;
  }, [schedule]);

  const handleToggleScheduleHour = useCallback((hour: number) => {
    setSchedule((prev) => {
      const current = normalizeShortHours(prev.scheduleHours);
      const exists = current.includes(hour);
      if (exists && current.length === 1) return prev;
      const next = exists
        ? current.filter((h) => h !== hour)
        : [...current, hour].sort((a, b) => a - b);
      return { ...prev, scheduleHours: next };
    });
  }, []);

  const handleSaveSchedule = useCallback(async () => {
    if (!canEdit || savingSchedule) return;
    setSavingSchedule(true);
    try {
      const payload: ShortDramaScheduleConfig = {
        autoSyncEnabled: schedule.autoSyncEnabled,
        scheduleMode: schedule.scheduleMode === "interval" ? "interval" : "fixed_hours",
        scheduleHours: normalizeShortHours(schedule.scheduleHours),
        intervalMinutes: Math.max(60, Math.min(1440, schedule.intervalMinutes || 720)),
      };
      const saved = await updateShortDramaSchedule(payload);
      setSchedule((prev) => ({
        ...prev,
        autoSyncEnabled: saved.autoSyncEnabled ?? payload.autoSyncEnabled,
        scheduleMode: saved.scheduleMode ?? payload.scheduleMode,
        scheduleHours: normalizeShortHours(saved.scheduleHours ?? payload.scheduleHours),
        intervalMinutes: saved.intervalMinutes ?? payload.intervalMinutes,
        timezone: saved.timezone ?? prev.timezone,
      }));
      onNotify("ok", "Đã lưu lịch quét tự động kho Phim Ngắn.");
      onRefresh();
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không lưu được lịch quét Phim Ngắn.",
      );
    } finally {
      setSavingSchedule(false);
    }
  }, [canEdit, onNotify, onRefresh, savingSchedule, schedule]);

  const accessModeOptions = useMemo(
    () =>
      [
        { value: "UNLOCK_ALL", label: "Mở full tập" },
        { value: "FREE_FIRST_N", label: "Mở N tập đầu" },
        { value: "LOCK_ALL", label: "Khoá toàn bộ" },
      ] as const,
    [],
  );

  const accessPolicySummary = useMemo(
    () =>
      `Thường: ${formatRuleSummary(accessPolicy.normalMode, accessPolicy.normalFreeEpisodes)} · VIP: ${formatRuleSummary(accessPolicy.vipMode, accessPolicy.vipFreeEpisodes)}`,
    [
      accessPolicy.normalFreeEpisodes,
      accessPolicy.normalMode,
      accessPolicy.vipFreeEpisodes,
      accessPolicy.vipMode,
    ],
  );

  const handleSaveAccessPolicy = useCallback(async () => {
    if (!canEdit || savingPolicy) return;
    setSavingPolicy(true);
    try {
      const saved = await updateShortDramaAccessPolicy({
        normalMode: accessPolicy.normalMode,
        normalFreeEpisodes: Math.max(0, Math.floor(accessPolicy.normalFreeEpisodes || 0)),
        vipMode: accessPolicy.vipMode,
        vipFreeEpisodes: Math.max(0, Math.floor(accessPolicy.vipFreeEpisodes || 0)),
      });
      setAccessPolicy(saved);
      broadcastLiveConfigSync();
      onNotify("ok", "Đã lưu chính sách mở khoá Phim Ngắn (Thường vs VIP).");
      onRefresh();
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không lưu được chính sách mở khoá.",
      );
    } finally {
      setSavingPolicy(false);
    }
  }, [accessPolicy, canEdit, onNotify, onRefresh, savingPolicy]);

  const handleApplySeriesPolicy = useCallback(
    async (
      item: ShortDramaAdminItem,
      preset: SeriesPresetKey,
      customPair?: ShortDramaAccessRulePair,
    ) => {
      if (!canEdit) return;
      const key = `${item.movie.provider}:${item.movie.slug}`.toLowerCase();
      if (preset === "custom" && !customPair) {
        const existing = accessPolicy.seriesOverrides[key];
        setCustomPolicyTarget({
          key,
          provider: item.movie.provider,
          slug: item.movie.slug,
          name: item.movie.name,
          normal: existing?.normal ?? {
            mode: accessPolicy.normalMode,
            freeEpisodes: accessPolicy.normalFreeEpisodes,
          },
          vip: existing?.vip ?? {
            mode: accessPolicy.vipMode,
            freeEpisodes: accessPolicy.vipFreeEpisodes,
          },
        });
        return;
      }
      if (savingSeriesPolicyKey === key) return;
      setSavingSeriesPolicyKey(key);
      try {
        const payload =
          preset === "inherit"
            ? { inherit: true }
            : preset === "unlock_all"
              ? {
                  inherit: false,
                  normal: { mode: "UNLOCK_ALL" as const, freeEpisodes: 0 },
                  vip: { mode: "UNLOCK_ALL" as const, freeEpisodes: 0 },
                }
              : preset === "lock_vip"
                ? {
                    inherit: false,
                    normal: { mode: "FREE_FIRST_N" as const, freeEpisodes: 1 },
                    vip: { mode: "FREE_FIRST_N" as const, freeEpisodes: 1 },
                  }
                : { inherit: false, normal: customPair!.normal, vip: customPair!.vip };
        const saved = await updateShortDramaSeriesAccessPolicy(
          item.movie.provider,
          item.movie.slug,
          payload,
        );
        setAccessPolicy(saved);
        setCustomPolicyTarget((cur) => (cur?.key === key ? null : cur));
        broadcastLiveConfigSync();
        onNotify(
          "ok",
          preset === "inherit"
            ? `Đã đưa "${item.movie.name}" về chính sách mặc định.`
            : `Đã cập nhật chính sách mở khoá cho "${item.movie.name}".`,
        );
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không cập nhật được quyền xem riêng.",
        );
      } finally {
        setSavingSeriesPolicyKey(null);
      }
    },
    [accessPolicy, canEdit, onNotify, savingSeriesPolicyKey],
  );

  return (
    <div className="space-y-5 text-xs">
      {/* Chinh sach mo khoa tap Phim Ngan: Thuong vs VIP */}
      <section className="motion-fade-up space-y-3 rounded-2xl border border-border bg-surface/85 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
              <Shield className="size-4 text-amber-400" />
              <span>Chính sách mở khoá Phim Ngắn (Thường vs VIP)</span>
            </h3>
            <p className="mt-0.5 text-muted">
              Mặc định toàn kho: <strong className="text-fg">{accessPolicySummary}</strong>. Áp dụng
              ngay trên máy chủ; tập bị khoá không trả URL phát.
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              disabled={savingPolicy}
              onClick={() => void handleSaveAccessPolicy()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-amber-500 px-4 text-xs font-bold text-[#14161b] hover:bg-amber-400 disabled:opacity-50"
            >
              <Save className="size-3.5" />
              <span>{savingPolicy ? "Đang lưu..." : "Lưu chính sách"}</span>
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-border bg-canvas/60 p-3">
            <span className="text-[11px] font-bold text-fg">Tài khoản Thường (và khách)</span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Chính sách mở khoá cho tài khoản Thường"
                disabled={!canEdit}
                value={accessPolicy.normalMode}
                onChange={(e) =>
                  setAccessPolicy((prev) => ({
                    ...prev,
                    normalMode: e.target.value as ShortDramaAccessMode,
                  }))
                }
                className="h-9 flex-1 rounded-xl border border-border bg-surface px-3 font-semibold text-fg disabled:opacity-50"
              >
                {accessModeOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {accessPolicy.normalMode === "FREE_FIRST_N" && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                  <span>N =</span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    disabled={!canEdit}
                    aria-label="Số tập mở miễn phí cho tài khoản Thường"
                    value={accessPolicy.normalFreeEpisodes}
                    onChange={(e) =>
                      setAccessPolicy((prev) => ({
                        ...prev,
                        normalFreeEpisodes: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      }))
                    }
                    className="h-9 w-20 rounded-xl border border-border bg-surface px-2.5 font-bold text-fg disabled:opacity-50"
                  />
                </label>
              )}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-amber-500/25 bg-canvas/60 p-3">
            <span className="text-[11px] font-bold text-amber-300">Tài khoản VIP</span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Chính sách mở khoá cho tài khoản VIP"
                disabled={!canEdit}
                value={accessPolicy.vipMode}
                onChange={(e) =>
                  setAccessPolicy((prev) => ({
                    ...prev,
                    vipMode: e.target.value as ShortDramaAccessMode,
                  }))
                }
                className="h-9 flex-1 rounded-xl border border-border bg-surface px-3 font-semibold text-fg disabled:opacity-50"
              >
                {accessModeOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {accessPolicy.vipMode === "FREE_FIRST_N" && (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-muted">
                  <span>N =</span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    disabled={!canEdit}
                    aria-label="Số tập mở cho tài khoản VIP"
                    value={accessPolicy.vipFreeEpisodes}
                    onChange={(e) =>
                      setAccessPolicy((prev) => ({
                        ...prev,
                        vipFreeEpisodes: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                      }))
                    }
                    className="h-9 w-20 rounded-xl border border-border bg-surface px-2.5 font-bold text-fg disabled:opacity-50"
                  />
                </label>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Dieu khien lich quet tu dong Phim Ngan de kiem soat chi phi R2 Class A / API */}
      <section className="motion-fade-up space-y-3 rounded-2xl border border-border bg-surface/85 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
              <Clock className="size-4 text-brand" />
              <span>Lịch quét tự động Phim Ngắn (R2 / API)</span>
            </h3>
            <p className="mt-0.5 text-muted">
              Trạng thái hiện tại:{" "}
              <strong className={schedule.autoSyncEnabled ? "text-emerald-300" : "text-amber-300"}>
                {scheduleSummary}
              </strong>
              . Tắt hoặc giãn lịch để giảm lượt Class A / request nguồn ngoài.
            </p>
          </div>

          {canEdit && (
            <button
              type="button"
              disabled={savingSchedule}
              onClick={() => void handleSaveSchedule()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              <Save className="size-3.5" />
              <span>{savingSchedule ? "Đang lưu..." : "Lưu lịch quét"}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-canvas/60 px-3.5 py-2.5">
          <label className="inline-flex cursor-pointer items-center gap-2 font-bold text-fg">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={schedule.autoSyncEnabled}
              onChange={(e) =>
                setSchedule((prev) => ({ ...prev, autoSyncEnabled: e.target.checked }))
              }
              className="size-4 accent-sky-500"
            />
            <span>Bật tự động cập nhật kho Phim Ngắn</span>
          </label>

          <select
            aria-label="Chế độ lịch quét Phim Ngắn"
            disabled={!canEdit || !schedule.autoSyncEnabled}
            value={schedule.scheduleMode === "interval" ? "interval" : "fixed_hours"}
            onChange={(e) =>
              setSchedule((prev) => ({
                ...prev,
                scheduleMode: e.target.value === "interval" ? "interval" : "fixed_hours",
              }))
            }
            className="h-9 rounded-xl border border-border bg-surface px-3 font-semibold text-fg disabled:opacity-50"
          >
            <option value="fixed_hours">Khung giờ cố định (giờ VN)</option>
            <option value="interval">Lặp lại theo chu kỳ (phút)</option>
          </select>
        </div>

        {schedule.autoSyncEnabled && schedule.scheduleMode !== "interval" && (
          <div className="space-y-2 rounded-xl border border-border bg-canvas/50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-muted">
                Khung giờ quét mỗi ngày ({schedule.timezone || "Asia/Ho_Chi_Minh"}):
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setSchedule((prev) => ({ ...prev, scheduleHours: [0, 6] }))}
                  className="rounded-lg border border-sky-400/40 bg-sky-500/10 px-2.5 py-1 text-[10px] font-bold text-sky-300 hover:bg-sky-500/20"
                >
                  Đặt 00:00 &amp; 06:00 (Tiết kiệm Class A)
                </button>
              )}
            </div>
            <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
              {SHORT_ALL_HOURS.map((h) => {
                const active = schedule.scheduleHours.includes(h);
                return (
                  <button
                    key={h}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => handleToggleScheduleHour(h)}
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

        {schedule.autoSyncEnabled && schedule.scheduleMode === "interval" && (
          <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-border bg-canvas/50 p-3">
            <label className="text-[11px] font-semibold text-muted">
              Chu kỳ quét (phút, tối thiểu 60):
            </label>
            <input
              type="number"
              min={60}
              max={1440}
              disabled={!canEdit}
              value={schedule.intervalMinutes}
              onChange={(e) =>
                setSchedule((prev) => ({
                  ...prev,
                  intervalMinutes: Math.max(60, Number(e.target.value) || 60),
                }))
              }
              className="h-9 w-28 rounded-xl border border-border bg-surface px-3 font-bold text-fg"
            />
            {canEdit && (
              <div className="flex flex-wrap gap-1.5">
                {SHORT_INTERVAL_PRESETS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setSchedule((prev) => ({ ...prev, intervalMinutes: mins }))}
                    className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold ${
                      schedule.intervalMinutes === mins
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
      </section>

      {/* Khu nguon cao rieng cho Phim Ngan */}
      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-4 sm:p-5">
        <div>
          <h3 className="text-sm font-bold text-fg">Nguồn Phim Ngắn &amp; Cập nhật kho</h3>
          <p className="mt-0.5 text-muted">
            Quản lý nguồn đồng bộ mặc định (Cloudflare R2 / MeoPhim XAPI) và nguồn mở rộng cho kho
            Phim Ngắn. Lịch quét tự động hiện tại: <strong className="text-fg">{scheduleSummary}</strong>,
            hoặc bấm nút quét thủ công bên dưới.
          </p>
        </div>

        {canCreate && (
          <form onSubmit={handleAddSource} className="grid gap-2.5 sm:grid-cols-4">
            <input
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              placeholder="Tên nguồn (VD: Drama Mới)"
              className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60"
            />
            <input
              value={sourceUrl}
              onChange={(e) => setSourceUrl(e.target.value)}
              placeholder="API chuẩn MeoPhim XAPI / .m3u8 / .mp4 (https://...)"
              className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60"
            />
            <input
              value={sourceCdn}
              onChange={(e) => setSourceCdn(e.target.value)}
              placeholder="CDN ảnh (tuỳ chọn)"
              className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60"
            />
            <button
              type="submit"
              disabled={adding}
              className="rounded-xl bg-brand px-4 py-2 font-bold text-brand-fg transition hover:brightness-110 disabled:opacity-50"
            >
              {adding ? "Đang thêm..." : "+ Thêm nguồn & Cào ngay"}
            </button>
          </form>
        )}

        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-canvas/50">
          {sources.map((src) => {
            const armed = confirmDelete.armedId === src.id;
            const cleanName = src.builtIn
              ? src.name.replace(/(?:phimnganapi|phimaihot)/gi, "Kho Phim Ngắn Nội Bộ")
              : src.name;
            const cleanMeta = src.builtIn
              ? "Nguồn đồng bộ nội bộ của hệ thống"
              : src.baseUrl;
            return (
              <div
                key={src.id}
                className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-fg">{cleanName}</span>
                    <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted">
                      {src.id}
                    </span>
                    <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-semibold text-brand">
                      {formatCount(src.itemCount)} phim
                    </span>
                    {src.hiddenCount > 0 && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                        {formatCount(src.hiddenCount)} ẩn
                      </span>
                    )}
                    {src.crawling && (
                      <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                        {src.builtIn ? "Đang cập nhật..." : "Đang cào..."}
                      </span>
                    )}
                  </div>
                  <p className="truncate text-[11px] text-muted">
                    {cleanMeta}
                    {src.lastCrawledAtMs > 0
                      ? ` · Quét gần nhất: ${new Date(src.lastCrawledAtMs).toLocaleString("vi-VN")}`
                      : ""}
                    {src.lastError ? ` · Lỗi: ${src.lastError}` : ""}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {canEdit && (
                    <button
                      type="button"
                      disabled={src.crawling}
                      onClick={() => void handleCrawl(src)}
                      className="rounded-lg border border-border bg-surface px-2.5 py-1.5 font-semibold text-fg hover:border-brand/50 disabled:opacity-40"
                    >
                      {src.crawling
                        ? src.builtIn
                          ? "Đang cập nhật"
                          : "Đang cào"
                        : src.builtIn
                          ? "Cập nhật phim mới"
                          : "Cào lại"}
                    </button>
                  )}
                  {!src.builtIn && canEdit && (
                    <button
                      type="button"
                      onClick={() => void handleToggleSource(src)}
                      className={`rounded-lg border px-2.5 py-1.5 font-semibold ${
                        src.enabled
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                          : "border-border bg-surface text-muted"
                      }`}
                    >
                      {src.enabled ? "Đang bật" : "Đang tắt"}
                    </button>
                  )}
                  {!src.builtIn && canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDeleteSource(src)}
                      title={armed ? "Bấm lần nữa để xoá" : "Xoá nguồn"}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 font-semibold ${
                        armed
                          ? "border-red-500 bg-red-600 text-white"
                          : "border-border bg-surface text-red-300 hover:border-red-500/40"
                      }`}
                    >
                      <TrashIcon width={13} height={13} />
                      <span>{armed ? "Xác nhận" : "Xoá"}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Khu quan ly tat/bat phim an */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-border bg-surface/80 p-4">
          <form onSubmit={handleSearch} className="flex min-w-[220px] flex-1 gap-2">
            <div className="relative flex-1">
              <SearchIcon
                width={14}
                height={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Tìm tên hoặc slug phim ngắn..."
                className="w-full rounded-xl border border-border bg-canvas py-2 pl-8 pr-3 text-fg outline-none focus:border-brand/60"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110"
            >
              Tìm
            </button>
          </form>

          <select
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          >
            <option value="all">Tất cả nguồn</option>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            value={visibilityFilter}
            onChange={(e) => {
              setVisibilityFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          >
            <option value="all">Hiện &amp; Ẩn</option>
            <option value="visible">Đang hiển thị</option>
            <option value="hidden">Đang ẩn</option>
          </select>

          {canEdit && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleBulkVisibility(true)}
                className={`rounded-xl border px-3 py-2 font-semibold ${
                  confirmBulk.armedId === "hide_all"
                    ? "border-red-500 bg-red-600 text-white"
                    : "border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                }`}
              >
                {confirmBulk.armedId === "hide_all" ? "Xác nhận ẩn tất cả?" : "Ẩn hàng loạt"}
              </button>
              <button
                type="button"
                onClick={() => handleBulkVisibility(false)}
                className={`rounded-xl border px-3 py-2 font-semibold ${
                  confirmBulk.armedId === "show_all"
                    ? "border-emerald-400 bg-emerald-600 text-white"
                    : "border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                }`}
              >
                {confirmBulk.armedId === "show_all" ? "Xác nhận bật tất cả?" : "Bật hiện tất cả"}
              </button>
            </div>
          )}
        </div>

        {auxError && (
          <p className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-amber-300">
            {auxError}
          </p>
        )}

        {error && (
          <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-red-300">
            {error}
          </p>
        )}

        {loading && items.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface/60 p-8 text-center text-muted">
            Đang tải danh sách phim ngắn...
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface/60 p-8 text-center text-muted">
            Không có phim nào khớp bộ lọc.
          </div>
        ) : (
          <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface/75">
            {items.map((item) => {
              const ovKey = `${item.movie.provider}:${item.movie.slug}`;
              const policyKey = ovKey.toLowerCase();
              const seriesOverride = accessPolicy.seriesOverrides[policyKey];
              const presetValue = classifySeriesOverride(seriesOverride);
              const isSavingPolicy = savingSeriesPolicyKey === policyKey;
              const isCustomOpen = customPolicyTarget?.key === policyKey;
              const currentAspect = overrideMap[ovKey]?.viewAspect ?? "auto";
              const isSavingAspect = savingAspectKey === ovKey;
              return (
                <div key={ovKey} className="space-y-2 px-4 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-fg">{item.movie.name}</span>
                        <span className="rounded bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-muted">
                          {item.movie.provider}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            item.hidden
                              ? "bg-amber-500/15 text-amber-300"
                              : "bg-emerald-500/15 text-emerald-300"
                          }`}
                        >
                          {item.hidden ? "Đang ẩn" : "Đang hiện"}
                        </span>
                        {seriesOverride && (
                          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            Quyền riêng
                          </span>
                        )}
                      </div>
                      <p className="truncate text-[11px] text-muted">
                        /{item.movie.slug}
                        {item.movie.lang ? ` · ${item.movie.lang}` : ""}
                      </p>
                    </div>

                    {canEdit && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Chính sách mở khoá cho ${item.movie.name}`}
                          disabled={isSavingPolicy}
                          value={presetValue}
                          onChange={(e) =>
                            void handleApplySeriesPolicy(item, e.target.value as SeriesPresetKey)
                          }
                          className="h-8 rounded-full border border-border bg-canvas px-2.5 text-[11px] font-semibold text-fg disabled:opacity-50"
                        >
                          <option value="inherit">Theo mặc định</option>
                          <option value="unlock_all">Mở full cho Thường &amp; VIP</option>
                          <option value="lock_vip">Khoá VIP (1 tập miễn phí)</option>
                          <option value="custom">
                            {seriesOverride && presetValue === "custom"
                              ? `Tuỳ chỉnh (${formatRuleSummary(seriesOverride.normal.mode, seriesOverride.normal.freeEpisodes)} / ${formatRuleSummary(seriesOverride.vip.mode, seriesOverride.vip.freeEpisodes)})`
                              : "Tuỳ chỉnh nhanh..."}
                          </option>
                        </select>

                        <div
                          role="group"
                          aria-label={`Tỷ lệ khung ${item.movie.name}`}
                          className="inline-flex items-center rounded-full border border-border bg-canvas/80 p-0.5"
                        >
                          {aspectOptions.map((opt) => {
                            const active = currentAspect === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                disabled={isSavingAspect}
                                onClick={() => void handleChangeViewAspect(item, opt.value)}
                                className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition disabled:opacity-50 ${
                                  active
                                    ? opt.value === "vertical"
                                      ? "bg-sky-500 text-white shadow-xs"
                                      : opt.value === "landscape"
                                        ? "bg-blue-600 text-white shadow-xs"
                                        : "bg-brand text-brand-fg shadow-xs"
                                    : "text-muted hover:text-fg"
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleToggleMovie(item)}
                          className={`shrink-0 rounded-full border px-3.5 py-1.5 font-bold transition ${
                            item.hidden
                              ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                              : "border-amber-500/50 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                          }`}
                        >
                          {item.hidden ? "Bật hiện" : "Ẩn phim"}
                        </button>
                      </div>
                    )}
                  </div>

                  {isCustomOpen && customPolicyTarget && canEdit && (
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-canvas/70 p-2.5 text-[11px]">
                      <span className="font-bold text-amber-300">Thường:</span>
                      <select
                        value={customPolicyTarget.normal.mode}
                        onChange={(e) =>
                          setCustomPolicyTarget((cur) =>
                            cur
                              ? {
                                  ...cur,
                                  normal: {
                                    ...cur.normal,
                                    mode: e.target.value as ShortDramaAccessMode,
                                  },
                                }
                              : null,
                          )
                        }
                        className="h-8 rounded-lg border border-border bg-surface px-2 text-fg"
                      >
                        {accessModeOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      {customPolicyTarget.normal.mode === "FREE_FIRST_N" && (
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={customPolicyTarget.normal.freeEpisodes}
                          onChange={(e) =>
                            setCustomPolicyTarget((cur) =>
                              cur
                                ? {
                                    ...cur,
                                    normal: {
                                      ...cur.normal,
                                      freeEpisodes: Math.max(
                                        0,
                                        Math.floor(Number(e.target.value) || 0),
                                      ),
                                    },
                                  }
                                : null,
                            )
                          }
                          className="h-8 w-16 rounded-lg border border-border bg-surface px-2 font-bold text-fg"
                        />
                      )}

                      <span className="ml-1 font-bold text-amber-300">VIP:</span>
                      <select
                        value={customPolicyTarget.vip.mode}
                        onChange={(e) =>
                          setCustomPolicyTarget((cur) =>
                            cur
                              ? {
                                  ...cur,
                                  vip: {
                                    ...cur.vip,
                                    mode: e.target.value as ShortDramaAccessMode,
                                  },
                                }
                              : null,
                          )
                        }
                        className="h-8 rounded-lg border border-border bg-surface px-2 text-fg"
                      >
                        {accessModeOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      {customPolicyTarget.vip.mode === "FREE_FIRST_N" && (
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={customPolicyTarget.vip.freeEpisodes}
                          onChange={(e) =>
                            setCustomPolicyTarget((cur) =>
                              cur
                                ? {
                                    ...cur,
                                    vip: {
                                      ...cur.vip,
                                      freeEpisodes: Math.max(
                                        0,
                                        Math.floor(Number(e.target.value) || 0),
                                      ),
                                    },
                                  }
                                : null,
                            )
                          }
                          className="h-8 w-16 rounded-lg border border-border bg-surface px-2 font-bold text-fg"
                        />
                      )}

                      <div className="ml-auto flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isSavingPolicy}
                          onClick={() =>
                            void handleApplySeriesPolicy(item, "custom", {
                              normal: customPolicyTarget.normal,
                              vip: customPolicyTarget.vip,
                            })
                          }
                          className="h-8 rounded-lg bg-amber-500 px-3 font-bold text-[#14161b] hover:bg-amber-400 disabled:opacity-50"
                        >
                          Lưu riêng
                        </button>
                        {seriesOverride && (
                          <button
                            type="button"
                            disabled={isSavingPolicy}
                            onClick={() => void handleApplySeriesPolicy(item, "inherit")}
                            className="h-8 rounded-lg border border-border bg-surface px-2.5 font-semibold text-fg hover:border-amber-400/50 disabled:opacity-50"
                          >
                            Về mặc định
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setCustomPolicyTarget(null)}
                          className="h-8 rounded-lg border border-border bg-surface px-2.5 text-muted hover:text-fg"
                        >
                          Huỷ
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {meta && meta.totalPages > 1 && (
          <div className="flex items-center justify-between text-muted">
            <span>
              {formatCount(meta.totalItems)} phim · trang {meta.page}/{meta.totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={meta.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-full border border-border bg-surface px-3.5 py-1.5 font-semibold text-fg disabled:opacity-40"
              >
                Trang trước
              </button>
              <button
                type="button"
                disabled={meta.page >= meta.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-full border border-border bg-surface px-3.5 py-1.5 font-semibold text-fg disabled:opacity-40"
              >
                Trang sau
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
