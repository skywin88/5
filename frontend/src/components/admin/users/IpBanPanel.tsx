"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import {
  addIpBan,
  AdminApiError,
  clearAntiDevToolsStrikes,
  deleteIpBan,
  getAntiDevToolsStatus,
  listIpBans,
} from "../shared/admin-api";
import {
  hasAdminPerm,
  type AntiDevToolsStatus,
  type AdminAuthUser,
  type IpBanRule,
} from "../shared/admin-types";
import { BanShieldIcon } from "../shared/AdminIcons";

interface IpBanPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

function formatRemainingBanTime(expiresAt: string | null | undefined, nowMs: number): string {
  if (!expiresAt) return "Vĩnh viễn";
  const expMs = new Date(expiresAt).getTime();
  if (!Number.isFinite(expMs)) return "—";
  const diffMs = expMs - nowMs;
  if (diffMs <= 0) return "Đã hết hạn";
  const totalMinutes = Math.max(1, Math.floor(diffMs / 60_000));
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  return `Còn ${days} ngày ${hours} giờ ${minutes} phút`;
}

function isAutoAntiDevTools(rule: IpBanRule): boolean {
  const source = (rule.source ?? "").toLowerCase();
  const createdBy = (rule.createdBy ?? "").toLowerCase();
  return (
    source.includes("devtools") ||
    source.includes("anti_devtools") ||
    source.includes("auto") ||
    createdBy.includes("anti-devtools")
  );
}

export function IpBanPanel({ user, round, onNotify, onRefresh }: IpBanPanelProps) {
  const [bans, setBans] = useState<IpBanRule[] | null>(null);
  const [antiDevTools, setAntiDevTools] = useState<AntiDevToolsStatus | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [busy, setBusy] = useState(false);

  const canCreate = hasAdminPerm(user, "users", "create");
  const canDelete = hasAdminPerm(user, "users", "delete");

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const [bansResult, statusResult] = await Promise.allSettled([
        listIpBans(),
        getAntiDevToolsStatus(),
      ]);
      if (cancelled) return;

      if (bansResult.status === "fulfilled") {
        setBans(bansResult.value);
        setError(null);
      } else {
        const err = bansResult.reason;
        setError(err instanceof Error ? err.message : "Không tải được danh sách chặn IP.");
      }

      if (statusResult.status === "fulfilled") {
        setAntiDevTools(statusResult.value);
      }
      setNowMs(Date.now());
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const handleAdd = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canCreate || busy) return;
      if (!target.trim()) {
        onNotify("err", "Vui lòng nhập địa chỉ IP hoặc dải CIDR.");
        return;
      }

      setBusy(true);
      try {
        const isoExp = expiresAt ? new Date(expiresAt).toISOString() : null;
        const created = await addIpBan({
          target: target.trim(),
          reason: reason.trim() || undefined,
          expiresAt: isoExp,
        });
        setBans((prev) => [created, ...(prev ?? []).filter((b) => b.id !== created.id)]);
        setTarget("");
        setReason("");
        setExpiresAt("");
        onNotify("ok", `Đã chặn ${created.target}.`);
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không thêm được lệnh chặn IP.");
      } finally {
        setBusy(false);
      }
    },
    [busy, canCreate, expiresAt, onNotify, onRefresh, reason, target],
  );

  const handleRemove = useCallback(
    async (rule: IpBanRule) => {
      if (!canDelete) return;
      try {
        await deleteIpBan(rule.id);
        setBans((prev) => (prev ?? []).filter((item) => item.id !== rule.id));
        onNotify("ok", `Đã gỡ ban ${rule.target}.`);
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không gỡ được lệnh chặn IP.");
      }
    },
    [canDelete, onNotify, onRefresh],
  );

  const handleClearStrikes = useCallback(
    async (strikeTarget: string) => {
      if (!canDelete) return;
      try {
        await clearAntiDevToolsStrikes(strikeTarget);
        setAntiDevTools((prev) =>
          prev
            ? {
                ...prev,
                strikes: (prev.strikes ?? []).filter((item) => item.target !== strikeTarget),
              }
            : prev,
        );
        onNotify("ok", `Đã xoá bộ đếm cảnh báo Anti-DevTools cho ${strikeTarget}.`);
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không xoá được bộ đếm cảnh báo.",
        );
      }
    },
    [canDelete, onNotify],
  );

  const clientIpLabel = antiDevTools?.clientIp?.trim() || "Đang xác định";
  const strikeList = antiDevTools?.strikes ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-brand/35 bg-brand/10 px-4 py-3 text-xs">
        <p className="font-medium text-fg">
          IP hiện tại của bạn:{" "}
          <code className="rounded bg-canvas px-2 py-0.5 font-mono font-bold text-brand">
            {clientIpLabel}
          </code>{" "}
          — bạn luôn vào được Admin để gỡ ban
        </p>
        {antiDevTools?.enabled !== undefined && (
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              antiDevTools.enabled
                ? "bg-emerald-500/20 text-emerald-300"
                : "bg-chip text-muted"
            }`}
          >
            Anti-DevTools: {antiDevTools.enabled ? "Đang bật" : "Đang tắt"}
          </span>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
      <form
        onSubmit={handleAdd}
        className="h-fit space-y-3.5 rounded-2xl border border-border bg-surface/80 p-5"
      >
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-xl bg-red-500/15 text-red-400">
            <BanShieldIcon width={18} height={18} />
          </span>
          <div>
            <h3 className="text-sm font-bold text-fg">Thêm lệnh chặn IP / Subnet</h3>
            <p className="text-[11px] text-muted">Hỗ trợ IPv4, IPv6 và dải IPv4 CIDR.</p>
          </div>
        </div>

        <label className="block">
          <span className="text-xs font-medium text-muted">Địa chỉ IP hoặc CIDR</span>
          <input
            required
            disabled={!canCreate}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="203.0.113.5 hoặc 203.0.113.0/24"
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-xs text-fg outline-none focus:border-brand/60 disabled:opacity-50"
          />
        </label>

        <label className="block">
          <span className="text-xs font-medium text-muted">Lý do chặn</span>
          <input
            disabled={!canCreate}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Spam / Tấn công / Vi phạm quy định"
            maxLength={240}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-fg outline-none focus:border-brand/60 disabled:opacity-50"
          />
        </label>

        <label className="block">
          <span className="text-xs font-medium text-muted">Hết hạn (để trống = vĩnh viễn)</span>
          <input
            type="datetime-local"
            disabled={!canCreate}
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-fg outline-none focus:border-brand/60 disabled:opacity-50"
          />
        </label>

        {canCreate ? (
          <button
            type="submit"
            disabled={busy || !target.trim()}
            className="w-full rounded-full bg-brand px-4 py-2.5 text-xs font-bold text-brand-fg transition hover:brightness-110 disabled:opacity-45"
          >
            {busy ? "Đang áp dụng…" : "Chặn IP / Subnet ngay"}
          </button>
        ) : (
          <p className="text-xs text-muted">Tài khoản chỉ có quyền xem danh sách chặn IP.</p>
        )}
      </form>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-fg">
            Danh sách IP đang bị chặn ({bans?.length ?? 0})
          </h3>
        </div>

        {error ? (
          <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
            {error}
          </p>
        ) : !bans ? (
          <div className="skeleton h-44 rounded-2xl" />
        ) : bans.length === 0 ? (
          <div className="rounded-2xl border border-border bg-surface/60 p-6 text-center text-xs text-muted">
            Chưa có địa chỉ IP hoặc dải mạng nào bị chặn.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-border bg-surface/75">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-border bg-canvas/60 text-[11px] uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3">IP / CIDR</th>
                  <th className="px-4 py-3">Nguồn</th>
                  <th className="px-4 py-3">Lý do</th>
                  <th className="px-4 py-3">Người tạo</th>
                  <th className="px-4 py-3">Còn lại / Hết hạn</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {bans.map((rule) => {
                  const autoBanned = isAutoAntiDevTools(rule);
                  const metaTooltip = [
                    rule.lastPath ? `Đường dẫn: ${rule.lastPath}` : null,
                    rule.userAgent ? `User-Agent: ${rule.userAgent}` : null,
                  ]
                    .filter(Boolean)
                    .join("\n");
                  const remainingText = formatRemainingBanTime(rule.expiresAt, nowMs);

                  return (
                    <tr key={rule.id} className="hover:bg-surface-hover/50">
                      <td className="px-4 py-3">
                        <span
                          title={metaTooltip || undefined}
                          className="font-mono font-semibold text-fg"
                        >
                          {rule.target}
                        </span>
                        {(rule.lastPath || rule.userAgent) && (
                          <span
                            title={metaTooltip}
                            className="mt-0.5 block max-w-[180px] truncate text-[10px] text-muted"
                          >
                            {rule.lastPath || rule.userAgent}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            autoBanned
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-chip text-muted"
                          }`}
                        >
                          {autoBanned ? "Auto Anti-DevTools" : "Thủ công"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted" title={metaTooltip || undefined}>
                        {rule.reason || "—"}
                      </td>
                      <td className="px-4 py-3 text-muted">
                        <span>{rule.createdBy}</span>
                        <span className="block text-[10px]" suppressHydrationWarning>
                          {relativeTime(rule.bannedAt || rule.createdAt)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted">
                        <span
                          className={`block font-medium ${
                            rule.expiresAt ? "text-amber-300" : "text-fg"
                          }`}
                        >
                          {remainingText}
                        </span>
                        {rule.expiresAt && (
                          <span className="block text-[10px]" suppressHydrationWarning>
                            {new Date(rule.expiresAt).toLocaleString("vi-VN")}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => void handleRemove(rule)}
                            aria-label={`Gỡ ban ${rule.target}`}
                            className="inline-flex items-center gap-1 rounded-full border border-border bg-canvas px-3 py-1 text-[11px] font-semibold text-fg hover:border-red-500/40 hover:text-red-400"
                          >
                            <TrashIcon width={12} height={12} />
                            <span>Gỡ ban</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {strikeList.length > 0 && (
          <div className="rounded-2xl border border-border bg-surface/70 p-4">
            <h4 className="text-xs font-bold text-fg">
              IP đang bị theo dõi Anti-DevTools ({strikeList.length})
            </h4>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {strikeList.map((entry) => (
                <div
                  key={entry.target}
                  title={[
                    entry.lastReason ? `Lý do: ${entry.lastReason}` : null,
                    entry.lastPath ? `Path: ${entry.lastPath}` : null,
                    entry.userAgent ? `UA: ${entry.userAgent}` : null,
                  ]
                    .filter(Boolean)
                    .join("\n")}
                  className="inline-flex items-center gap-2 rounded-full border border-border bg-canvas px-3 py-1 text-[11px]"
                >
                  <span className="font-mono font-semibold text-fg">{entry.target}</span>
                  <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                    {entry.strikes} strike
                  </span>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => void handleClearStrikes(entry.target)}
                      className="text-muted hover:text-red-400"
                    >
                      Xoá
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
    </div>
  );
}
