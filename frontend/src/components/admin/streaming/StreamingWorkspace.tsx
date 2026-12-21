"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import type { AdminAuthUser, StreamingSubTab } from "../shared/admin-types";
import { getStreamingOverview } from "../shared/cms-streaming-api";
import {
  DEFAULT_PLAYER_INFRA_CONFIG,
  type BrokenLinkReport,
  type PlayerInfraConfig,
  type ServerNodeConfig,
} from "../shared/cms-streaming-types";
import { BrokenLinksPanel } from "./BrokenLinksPanel";
import { CrawlSourcesPanel } from "./CrawlSourcesPanel";
import { HlsRulesPanel } from "./HlsRulesPanel";
import { PlayerConfigPanel } from "./PlayerConfigPanel";
import { ServerNodesPanel } from "./ServerNodesPanel";
import { TvChannelsPanel } from "./TvChannelsPanel";

export type { StreamingSubTab };

interface StreamingWorkspaceProps {
  user: AdminAuthUser;
  round: number;
  requestedSubTab?: StreamingSubTab;
  onSubTabChange?: (subTab: StreamingSubTab) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function StreamingWorkspace({
  user,
  round,
  requestedSubTab,
  onSubTabChange,
  onNotify,
}: StreamingWorkspaceProps) {
  const [localSubTab, setLocalSubTab] = useState<StreamingSubTab>(requestedSubTab ?? "nodes");
  const subTab = requestedSubTab ?? localSubTab;
  const selectSubTab = useCallback(
    (next: StreamingSubTab) => {
      setLocalSubTab(next);
      onSubTabChange?.(next);
    },
    [onSubTabChange],
  );
  const [nodes, setNodes] = useState<ServerNodeConfig[]>([]);
  const [playerConfig, setPlayerConfig] = useState<PlayerInfraConfig>(
    DEFAULT_PLAYER_INFRA_CONFIG,
  );
  const [brokenLinks, setBrokenLinks] = useState<BrokenLinkReport[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadOverview() {
      try {
        const data = await getStreamingOverview();
        if (cancelled) return;
        setNodes(data.nodes);
        setPlayerConfig(data.playerConfig);
        setBrokenLinks(data.brokenLinks);
        setOverviewError(null);
      } catch (err) {
        if (!cancelled) {
          setOverviewError(
            err instanceof Error ? err.message : "Không tải được tổng quan hạ tầng phát.",
          );
        }
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }
    void loadOverview();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const activeBrokenCount = useMemo(
    () => brokenLinks.filter((item) => item.status === "broken").length,
    [brokenLinks],
  );

  const tabs = useMemo(
    () =>
      [
        ["nodes", `Máy chủ Phát & Cân bằng tải${nodes.length > 0 ? ` (${nodes.length})` : ""}`],
        ["sources", "Nguồn Tuỳ Biến & Crawl Tự Động"],
        [
          "broken",
          `Giám sát Link Hỏng${activeBrokenCount > 0 ? ` (${activeBrokenCount})` : ""}`,
        ],
        ["player", "Cấu hình Player"],
        ["hls", "Rule Lọc QC HLS"],
        ["tv", "Truyền hình (TV)"],
      ] as const,
    [activeBrokenCount, nodes.length],
  );

  const handleNodesChange = useCallback((next: ServerNodeConfig[]) => {
    setNodes(next);
  }, []);

  const handlePlayerSaved = useCallback((next: PlayerInfraConfig) => {
    setPlayerConfig(next);
  }, []);

  const handleLinksChange = useCallback((next: BrokenLinkReport[]) => {
    setBrokenLinks(next);
  }, []);

  return (
    <div className="space-y-5">
      <div className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => selectSubTab(id)}
            className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold transition ${
              subTab === id
                ? "bg-brand text-brand-fg shadow-sm"
                : "border border-border bg-surface text-muted hover:border-brand/40 hover:text-fg"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {overviewError && (subTab === "nodes" || subTab === "broken" || subTab === "player") ? (
        <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
          {overviewError}
        </p>
      ) : !loaded && (subTab === "nodes" || subTab === "broken" || subTab === "player") ? (
        <div className="skeleton h-64 rounded-2xl" />
      ) : subTab === "nodes" ? (
        <ServerNodesPanel
          user={user}
          nodes={nodes}
          onNodesChange={handleNodesChange}
          onNotify={onNotify}
        />
      ) : subTab === "sources" ? (
        <CrawlSourcesPanel user={user} round={round} onNotify={onNotify} />
      ) : subTab === "broken" ? (
        <BrokenLinksPanel
          user={user}
          links={brokenLinks}
          onLinksChange={handleLinksChange}
          onNotify={onNotify}
        />
      ) : subTab === "player" ? (
        <PlayerConfigPanel
          user={user}
          config={playerConfig}
          onSaved={handlePlayerSaved}
          onNotify={onNotify}
        />
      ) : subTab === "hls" ? (
        <HlsRulesPanel user={user} round={round} onNotify={onNotify} />
      ) : (
        <TvChannelsPanel user={user} round={round} onNotify={onNotify} />
      )}
    </div>
  );
}
