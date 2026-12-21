"use client";

import { useCallback, useMemo, useState } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { CheckIcon, TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { RefreshIcon } from "../shared/AdminIcons";
import { probeServerNodes, saveServerNodes } from "../shared/cms-streaming-api";
import type {
  ServerHealthStatus,
  ServerNodeConfig,
  ServerRegion,
} from "../shared/cms-streaming-types";

export { CrawlSourcesPanel } from "./CrawlSourcesPanel";

interface ServerNodesPanelProps {
  user: AdminAuthUser;
  nodes: ServerNodeConfig[];
  onNodesChange: (next: ServerNodeConfig[]) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

const HEALTH_BADGE: Record<ServerHealthStatus, { label: string; cls: string }> = {
  healthy: { label: "Khoẻ mạnh", cls: "bg-emerald-500/20 text-emerald-300" },
  degraded: { label: "Chậm / Chập chờn", cls: "bg-amber-500/20 text-amber-300" },
  down: { label: "Ngắt kết nối", cls: "bg-red-500/20 text-red-300" },
  unknown: { label: "Chưa kiểm tra", cls: "bg-chip text-muted" },
};

export function ServerNodesPanel({
  user,
  nodes,
  onNodesChange,
  onNotify,
}: ServerNodesPanelProps) {
  const [probing, setProbing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newLabel, setNewLabel] = useState("");

  const canCreate = hasAdminPerm(user, "streaming", "create");
  const canEdit = hasAdminPerm(user, "streaming", "edit");
  const canDelete = hasAdminPerm(user, "streaming", "delete");

  const enabledWeightTotal = useMemo(
    () =>
      nodes
        .filter((n) => n.enabled)
        .reduce((sum, n) => sum + Math.max(0, n.weight || 0), 0),
    [nodes],
  );

  const updateNode = useCallback(
    (index: number, patch: Partial<ServerNodeConfig>) => {
      onNodesChange(nodes.map((n, idx) => (idx === index ? { ...n, ...patch } : n)));
    },
    [nodes, onNodesChange],
  );

  const handleAddNode = useCallback(() => {
    const cleanCode = newCode.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "");
    if (!cleanCode) {
      onNotify("err", "Vui lòng nhập mã Server Node hợp lệ (a-z, 0-9, -).");
      return;
    }
    if (nodes.some((n) => n.code.toLowerCase() === cleanCode)) {
      onNotify("err", `Node '${cleanCode}' đã tồn tại.`);
      return;
    }
    const created: ServerNodeConfig = {
      code: cleanCode,
      label: newLabel.trim() || cleanCode.toUpperCase(),
      enabled: true,
      priority: nodes.length + 1,
      weight: 50,
      region: "all",
      backupCode: "",
      healthStatus: "unknown",
      lastLatencyMs: null,
      lastCheckedAt: null,
    };
    onNodesChange([...nodes, created]);
    setNewCode("");
    setNewLabel("");
  }, [newCode, newLabel, nodes, onNodesChange, onNotify]);

  const handleRemoveNode = useCallback(
    (code: string) => {
      onNodesChange(nodes.filter((n) => n.code !== code));
    },
    [nodes, onNodesChange],
  );

  const handleProbe = useCallback(async () => {
    if (probing) return;
    setProbing(true);
    try {
      const probed = await probeServerNodes(nodes);
      onNodesChange(probed);
      const healthyCount = probed.filter((n) => n.healthStatus === "healthy").length;
      onNotify(
        "ok",
        `Đã kiểm tra sức khoẻ ${probed.length} server (${healthyCount} server khoẻ mạnh).`,
      );
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Kiểm tra sức khoẻ server thất bại.",
      );
    } finally {
      setProbing(false);
    }
  }, [nodes, onNodesChange, onNotify, probing]);

  const handleSave = useCallback(async () => {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      const saved = await saveServerNodes(nodes);
      onNodesChange(saved);
      broadcastLiveConfigSync();
      onNotify("ok", "Đã lưu cấu hình cân bằng tải & ưu tiên Server.");
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không lưu được cấu hình Server.",
      );
    } finally {
      setSaving(false);
    }
  }, [canEdit, nodes, onNodesChange, onNotify, saving]);

  return (
    <div className="space-y-5 text-xs">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/85 p-4">
        <div>
          <h2 className="text-sm font-bold text-fg">
            Cấu hình Máy chủ Phát &amp; Cân bằng tải ({nodes.length} nodes)
          </h2>
          <p className="mt-0.5 text-muted">
            Chỉnh thứ tự ưu tiên (số lớn hơn = ưu tiên cao hơn), trọng số phân tải (Weight), vùng (Region) và node dự phòng (Backup). Bấm Lưu sau khi đo latency nếu muốn giữ kết quả.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={probing || nodes.length === 0}
            onClick={() => void handleProbe()}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-4 py-2 font-semibold text-fg hover:border-brand/50 disabled:opacity-45"
          >
            <RefreshIcon width={14} height={14} className={probing ? "animate-spin" : ""} />
            <span>{probing ? "Đang đo latency…" : "Kiểm tra sức khoẻ Server"}</span>
          </button>

          {canEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
            >
              <CheckIcon width={14} height={14} />
              <span>{saving ? "Đang lưu…" : "Lưu cấu hình Server"}</span>
            </button>
          )}
        </div>
      </section>

      {nodes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-8 text-center text-muted">
          Chưa có Server Node nào từ backend.
        </div>
      ) : (
        <div className="space-y-3">
          {nodes.map((node, idx) => {
            const badge = HEALTH_BADGE[node.healthStatus] ?? HEALTH_BADGE.unknown;
            const sharePct =
              node.enabled && enabledWeightTotal > 0
                ? Math.round((Math.max(0, node.weight) / enabledWeightTotal) * 100)
                : 0;
            const otherCodes = nodes.filter((other) => other.code !== node.code);

            return (
              <div
                key={node.code}
                className="space-y-3 rounded-2xl border border-border bg-surface/80 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-lg bg-brand/15 px-2.5 py-1 font-mono font-bold text-brand">
                      {node.code}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span className="rounded-full bg-chip px-2.5 py-0.5 font-mono text-[10px] text-fg">
                      {node.lastLatencyMs !== null ? `${node.lastLatencyMs} ms` : "— ms"}
                    </span>
                    {node.lastCheckedAt && (
                      <span className="text-[11px] text-muted" suppressHydrationWarning>
                        Đo {relativeTime(node.lastCheckedAt)}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <span className="text-[11px] text-muted">
                      Tỷ trọng tải: <strong className="text-fg">{sharePct}%</strong>
                    </span>
                    <label className="flex items-center gap-1.5 font-semibold text-fg">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={node.enabled}
                        onChange={(e) => updateNode(idx, { enabled: e.target.checked })}
                      />
                      Kích hoạt
                    </label>
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => handleRemoveNode(node.code)}
                        aria-label={`Xoá node ${node.code}`}
                        className="rounded-full p-1 text-muted hover:text-red-400"
                      >
                        <TrashIcon width={14} height={14} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                  <label className="block">
                    <span className="text-muted">Tên hiển thị (Label)</span>
                    <input
                      disabled={!canEdit}
                      value={node.label}
                      onChange={(e) => updateNode(idx, { label: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
                    />
                  </label>

                  <label className="block">
                    <span className="text-muted">Độ ưu tiên (1–100, lớn hơn = ưu tiên cao)</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      disabled={!canEdit}
                      value={node.priority}
                      onChange={(e) =>
                        updateNode(idx, {
                          priority: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
                    />
                  </label>

                  <label className="block">
                    <span className="text-muted">Trọng số (Weight 0–100)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      disabled={!canEdit}
                      value={node.weight}
                      onChange={(e) =>
                        updateNode(idx, {
                          weight: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
                    />
                  </label>

                  <label className="block">
                    <span className="text-muted">Vùng phục vụ (Region)</span>
                    <select
                      disabled={!canEdit}
                      value={node.region}
                      onChange={(e) => updateNode(idx, { region: e.target.value as ServerRegion })}
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
                    >
                      <option value="all">Tất cả (all)</option>
                      <option value="vn">Việt Nam (vn)</option>
                      <option value="intl">Quốc tế (intl)</option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="text-muted">Node dự phòng (Backup)</span>
                    <select
                      disabled={!canEdit}
                      value={node.backupCode}
                      onChange={(e) => updateNode(idx, { backupCode: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
                    >
                      <option value="">Không chọn</option>
                      {otherCodes.map((other) => (
                        <option key={other.code} value={other.code}>
                          {other.label} ({other.code})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {(canCreate || canEdit) && (
        <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-border bg-surface/60 p-4">
          <label className="block">
            <span className="text-muted">Mã Node mới</span>
            <input
              value={newCode}
              onChange={(e) => setNewCode(e.target.value)}
              placeholder="server-5"
              className="mt-1 w-40 rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg"
            />
          </label>
          <label className="block min-w-[200px] flex-1">
            <span className="text-muted">Tên hiển thị</span>
            <input
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Server Dự Phòng #5"
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
          </label>
          <button
            type="button"
            onClick={handleAddNode}
            className="rounded-full border border-border bg-chip px-4 py-2 font-semibold text-fg hover:border-brand/50"
          >
            + Thêm Node mới
          </button>
        </div>
      )}
    </div>
  );
}
