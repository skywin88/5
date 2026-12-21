"use client";

import { relativeTime } from "@/lib/format";

import type { InteractionLog, ViewerLibrarySnapshot } from "../shared/admin-types";

function formatPos(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function UserActivityTab({
  library,
  interactionLogs,
}: {
  library: ViewerLibrarySnapshot;
  interactionLogs: InteractionLog[];
}) {
  const positionsList = Object.entries(library.positions ?? {});

  return (
    <div className="space-y-5 text-xs">
      <section className="space-y-2">
        <h4 className="font-bold text-fg">
          Lịch sử xem gần đây ({library.history?.length ?? 0}) · Vị trí đã lưu ({positionsList.length})
        </h4>
        {!library.history || library.history.length === 0 ? (
          <p className="rounded-xl bg-canvas/70 p-3 text-muted">Chưa có lịch sử xem.</p>
        ) : (
          <div className="max-h-48 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-canvas/60">
            {library.history.map((item, idx) => {
              const posKey = `${item.provider}:${item.slug}:${item.serverIndex ?? 0}:${item.episodeIndex ?? 0}`;
              const pos = library.positions?.[posKey];
              return (
                <div key={`${item.provider}-${item.slug}-${idx}`} className="flex items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-fg">{item.name}</p>
                    <p className="text-[11px] text-muted">
                      {item.provider} · {item.episodeName || "Tập 1"}
                      {typeof pos === "number" ? ` · dừng ở ${formatPos(pos)}` : ""}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] text-muted" suppressHydrationWarning>
                    {item.watchedAt ? relativeTime(new Date(item.watchedAt).toISOString()) : ""}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h4 className="font-bold text-fg">Từ khoá tìm kiếm ({library.searches?.length ?? 0})</h4>
        {!library.searches || library.searches.length === 0 ? (
          <p className="rounded-xl bg-canvas/70 p-3 text-muted">Chưa có lịch sử tìm kiếm.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {library.searches.map((entry, idx) => (
              <span
                key={`${entry.keyword}-${idx}`}
                className="rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] text-fg"
              >
                {entry.keyword}
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h4 className="font-bold text-fg">Phim yêu thích / Đã lưu ({library.favorites?.length ?? 0})</h4>
        {!library.favorites || library.favorites.length === 0 ? (
          <p className="rounded-xl bg-canvas/70 p-3 text-muted">Chưa lưu phim nào.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {library.favorites.slice(0, 24).map((fav, idx) => (
              <span
                key={`${fav.provider}-${fav.slug}-${idx}`}
                className="rounded-lg border border-border bg-canvas px-2.5 py-1 text-[11px] text-fg"
              >
                {fav.name} <span className="text-muted">({fav.provider})</span>
              </span>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h4 className="font-bold text-fg">Nhật ký tương tác ({interactionLogs?.length ?? 0})</h4>
        {!interactionLogs || interactionLogs.length === 0 ? (
          <p className="rounded-xl bg-canvas/70 p-3 text-muted">Chưa ghi nhận tương tác nào.</p>
        ) : (
          <div className="max-h-52 divide-y divide-border overflow-y-auto rounded-xl border border-border bg-canvas/60">
            {interactionLogs.map((log) => (
              <div key={log.id} className="flex items-start justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <p className="font-semibold text-fg">{log.action}</p>
                  <p className="truncate text-[11px] text-muted">
                    {log.detail || "—"} · IP {log.ip}
                  </p>
                </div>
                <span className="shrink-0 text-[11px] text-muted" suppressHydrationWarning>
                  {relativeTime(log.at)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
