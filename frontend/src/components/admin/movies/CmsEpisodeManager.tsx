"use client";

import { useCallback, useState } from "react";

import { TrashIcon } from "@/components/ui/icons";

import type {
  CmsEpisodeItem,
  CmsEpisodeServer,
  CmsSubtitleItem,
} from "../shared/cms-streaming-types";
import { slugifyVietnamese } from "../shared/cms-streaming-types";
import { CmsSubtitlesSection } from "./CmsSubtitlesSection";

interface CmsEpisodeManagerProps {
  servers: CmsEpisodeServer[];
  defaultServerIndex: number;
  subtitles: CmsSubtitleItem[];
  canSave: boolean;
  canUpload: boolean;
  onChangeServers: (servers: CmsEpisodeServer[], nextDefaultIndex: number) => void;
  onChangeSubtitles: (subtitles: CmsSubtitleItem[]) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

export function CmsEpisodeManager({
  servers,
  defaultServerIndex,
  subtitles,
  canSave,
  canUpload,
  onChangeServers,
  onChangeSubtitles,
  onNotify,
}: CmsEpisodeManagerProps) {
  const [selectedServerIdx, setSelectedServerIdx] = useState(0);

  const safeServerIdx = servers.length > 0 ? Math.min(selectedServerIdx, servers.length - 1) : 0;
  const activeServer = servers[safeServerIdx] ?? null;

  const addServer = useCallback(() => {
    const nextIdx = servers.length;
    const created: CmsEpisodeServer = {
      serverName: `Server #${nextIdx + 1}`,
      episodes: [
        { name: "Tập 01", slug: "tap-01", filename: "", linkEmbed: "", linkM3u8: "" },
      ],
    };
    onChangeServers([...servers, created], defaultServerIndex);
    setSelectedServerIdx(nextIdx);
  }, [defaultServerIndex, onChangeServers, servers]);

  const moveServer = useCallback(
    (index: number, delta: -1 | 1) => {
      const target = index + delta;
      if (target < 0 || target >= servers.length) return;
      const next = [...servers];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);

      let nextDefault = defaultServerIndex;
      if (defaultServerIndex === index) nextDefault = target;
      else if (defaultServerIndex === target) nextDefault = index;

      onChangeServers(next, nextDefault);
      if (safeServerIdx === index) setSelectedServerIdx(target);
      else if (safeServerIdx === target) setSelectedServerIdx(index);
    },
    [defaultServerIndex, onChangeServers, safeServerIdx, servers],
  );

  const removeServer = useCallback(
    (index: number) => {
      const next = servers.filter((_, idx) => idx !== index);
      let nextDefault = defaultServerIndex;
      if (next.length === 0) nextDefault = 0;
      else if (defaultServerIndex === index) nextDefault = 0;
      else if (defaultServerIndex > index) nextDefault = defaultServerIndex - 1;
      onChangeServers(next, Math.min(nextDefault, Math.max(0, next.length - 1)));
      setSelectedServerIdx(Math.max(0, Math.min(safeServerIdx, next.length - 1)));
    },
    [defaultServerIndex, onChangeServers, safeServerIdx, servers],
  );

  const updateServerName = useCallback(
    (index: number, serverName: string) => {
      const next = servers.map((srv, idx) => (idx === index ? { ...srv, serverName } : srv));
      onChangeServers(next, defaultServerIndex);
    },
    [defaultServerIndex, onChangeServers, servers],
  );

  const patchEpisodes = useCallback(
    (updater: (list: CmsEpisodeItem[]) => CmsEpisodeItem[]) => {
      if (!activeServer) return;
      const next = servers.map((srv, idx) =>
        idx === safeServerIdx ? { ...srv, episodes: updater(srv.episodes) } : srv,
      );
      onChangeServers(next, defaultServerIndex);
    },
    [activeServer, defaultServerIndex, onChangeServers, safeServerIdx, servers],
  );

  const addEpisode = useCallback(() => {
    patchEpisodes((list) => {
      const num = String(list.length + 1).padStart(2, "0");
      return [
        ...list,
        {
          name: `Tập ${num}`,
          slug: `tap-${num}`,
          filename: "",
          linkEmbed: "",
          linkM3u8: "",
        },
      ];
    });
  }, [patchEpisodes]);

  const updateEpisode = useCallback(
    (epIdx: number, patch: Partial<CmsEpisodeItem>) => {
      patchEpisodes((list) =>
        list.map((ep, idx) => (idx === epIdx ? { ...ep, ...patch } : ep)),
      );
    },
    [patchEpisodes],
  );

  const moveEpisode = useCallback(
    (epIdx: number, delta: -1 | 1) => {
      patchEpisodes((list) => {
        const target = epIdx + delta;
        if (target < 0 || target >= list.length) return list;
        const next = [...list];
        const [moved] = next.splice(epIdx, 1);
        next.splice(target, 0, moved);
        return next;
      });
    },
    [patchEpisodes],
  );

  const removeEpisode = useCallback(
    (epIdx: number) => {
      patchEpisodes((list) => list.filter((_, idx) => idx !== epIdx));
    },
    [patchEpisodes],
  );

  return (
    <div className="space-y-5">
      <section className="space-y-3 rounded-2xl border border-border bg-canvas/50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-muted">
              Danh sách Server &amp; Tập phim ({servers.length} server)
            </h4>
            <p className="mt-0.5 text-[11px] text-muted">
              Sắp xếp thứ tự server, chọn Server mặc định và khai báo link M3U8 / Embed cho từng tập.
            </p>
          </div>
          {canSave && (
            <button
              type="button"
              onClick={addServer}
              className="rounded-full bg-brand px-3.5 py-1.5 text-[11px] font-bold text-brand-fg hover:brightness-110"
            >
              + Thêm Server
            </button>
          )}
        </div>

        {servers.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-muted">
            Chưa có server phát nào. Hãy bấm &quot;+ Thêm Server&quot;.
          </p>
        ) : (
          <div className="space-y-2">
            {servers.map((srv, idx) => {
              const isSelected = idx === safeServerIdx;
              const isDefault = idx === defaultServerIndex;
              return (
                <div
                  key={`srv-${idx}`}
                  className={`flex flex-wrap items-center gap-2 rounded-xl border p-2.5 transition ${
                    isSelected
                      ? "border-brand/60 bg-surface"
                      : "border-border bg-canvas/60 hover:border-border/80"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedServerIdx(idx)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${
                      isSelected ? "bg-brand text-brand-fg" : "bg-chip text-fg"
                    }`}
                  >
                    #{idx + 1} ({srv.episodes.length} tập)
                  </button>

                  <input
                    value={srv.serverName}
                    disabled={!canSave}
                    onChange={(e) => updateServerName(idx, e.target.value)}
                    placeholder="Tên server (VD: Vietsub #1)"
                    className="min-w-[140px] flex-1 rounded-lg border border-border bg-canvas px-2.5 py-1 text-fg disabled:opacity-60"
                  />

                  <button
                    type="button"
                    disabled={!canSave}
                    onClick={() => onChangeServers(servers, idx)}
                    className={`rounded-full px-2.5 py-1 text-[10px] font-bold transition ${
                      isDefault
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "border border-border bg-canvas text-muted hover:text-fg"
                    }`}
                  >
                    {isDefault ? "★ Mặc định" : "Đặt mặc định"}
                  </button>

                  {canSave && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveServer(idx, -1)}
                        aria-label="Chuyển server lên"
                        className="rounded-lg border border-border bg-canvas px-2 py-1 text-[11px] text-fg disabled:opacity-35"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        disabled={idx === servers.length - 1}
                        onClick={() => moveServer(idx, 1)}
                        aria-label="Chuyển server xuống"
                        className="rounded-lg border border-border bg-canvas px-2 py-1 text-[11px] text-fg disabled:opacity-35"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        onClick={() => removeServer(idx)}
                        aria-label={`Xoá server ${srv.serverName}`}
                        className="rounded-lg p-1.5 text-muted hover:text-red-400"
                      >
                        <TrashIcon width={13} height={13} />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {activeServer && (
          <div className="space-y-2.5 border-t border-border pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-fg">
                Danh sách tập — {activeServer.serverName || `Server #${safeServerIdx + 1}`}
              </span>
              {canSave && (
                <button
                  type="button"
                  onClick={addEpisode}
                  className="rounded-full border border-brand/50 bg-brand/15 px-3 py-1 text-[11px] font-bold text-brand hover:bg-brand hover:text-brand-fg"
                >
                  + Thêm tập phim
                </button>
              )}
            </div>

            {activeServer.episodes.length === 0 ? (
              <p className="rounded-xl border border-dashed border-border p-4 text-center text-muted">
                Server này chưa có tập nào.
              </p>
            ) : (
              <div className="space-y-2">
                {activeServer.episodes.map((ep, epIdx) => (
                  <div
                    key={`ep-${safeServerIdx}-${epIdx}`}
                    className="space-y-2 rounded-xl border border-border bg-surface/80 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-brand">Tập #{epIdx + 1}</span>
                      {canSave && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={epIdx === 0}
                            onClick={() => moveEpisode(epIdx, -1)}
                            className="rounded border border-border px-2 py-0.5 text-[10px] text-fg disabled:opacity-35"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            disabled={epIdx === activeServer.episodes.length - 1}
                            onClick={() => moveEpisode(epIdx, 1)}
                            className="rounded border border-border px-2 py-0.5 text-[10px] text-fg disabled:opacity-35"
                          >
                            ↓
                          </button>
                          <button
                            type="button"
                            onClick={() => removeEpisode(epIdx)}
                            aria-label={`Xoá ${ep.name}`}
                            className="rounded p-1 text-muted hover:text-red-400"
                          >
                            <TrashIcon width={13} height={13} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="grid gap-2 sm:grid-cols-3">
                      <input
                        value={ep.name}
                        disabled={!canSave}
                        onChange={(e) => {
                          const nextName = e.target.value;
                          const shouldSyncSlug =
                            !ep.slug || ep.slug === slugifyVietnamese(ep.name);
                          updateEpisode(epIdx, {
                            name: nextName,
                            ...(shouldSyncSlug ? { slug: slugifyVietnamese(nextName) } : {}),
                          });
                        }}
                        placeholder="Tên tập (VD: Tập 01)"
                        className="rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-fg"
                      />
                      <input
                        value={ep.slug}
                        disabled={!canSave}
                        onChange={(e) => updateEpisode(epIdx, { slug: e.target.value })}
                        placeholder="Slug (tap-01)"
                        className="rounded-lg border border-border bg-canvas px-2.5 py-1.5 font-mono text-[11px] text-fg"
                      />
                      <input
                        value={ep.filename}
                        disabled={!canSave}
                        onChange={(e) => updateEpisode(epIdx, { filename: e.target.value })}
                        placeholder="Filename (tuỳ chọn)"
                        className="rounded-lg border border-border bg-canvas px-2.5 py-1.5 font-mono text-[11px] text-fg"
                      />
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        value={ep.linkM3u8}
                        disabled={!canSave}
                        onChange={(e) => updateEpisode(epIdx, { linkM3u8: e.target.value })}
                        placeholder="Link M3U8 (https://.../index.m3u8)"
                        className="rounded-lg border border-border bg-canvas px-2.5 py-1.5 font-mono text-[11px] text-fg"
                      />
                      <input
                        value={ep.linkEmbed}
                        disabled={!canSave}
                        onChange={(e) => updateEpisode(epIdx, { linkEmbed: e.target.value })}
                        placeholder="Link Embed iframe (https://...)"
                        className="rounded-lg border border-border bg-canvas px-2.5 py-1.5 font-mono text-[11px] text-fg"
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <CmsSubtitlesSection
        subtitles={subtitles}
        canSave={canSave}
        canUpload={canUpload}
        onChangeSubtitles={onChangeSubtitles}
        onNotify={onNotify}
      />
    </div>
  );
}
