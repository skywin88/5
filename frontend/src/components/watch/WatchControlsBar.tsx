"use client";

import Link from "next/link";
import { useMemo, type ReactNode } from "react";

import type { ServerNodeConfig } from "@/components/ads/SiteRuntimeProvider";
import { SaveButton } from "@/components/library/SaveButton";
import { MoonIcon, NextEpisodeIcon, PreviousEpisodeIcon, SunIcon, ThinWatchTogetherIcon } from "@/components/ui/icons";
import { ReportErrorModalButton } from "@/components/watch/CommunityWidgets";
import { episodeSlugOf, neutralServerLabel, watchEpisodeHref } from "@/lib/movie-routes";
import { isCleanProviderCode, PROVIDERS } from "@/lib/nav";
import { PROVIDER_PARAM, PUBLIC_DEFAULT_PROVIDER } from "@/lib/provider-alias";
import type { EpisodeServer, MovieDetail } from "@/lib/types";

interface WatchControlsBarProps {
  movie: MovieDetail;
  displayMovieName: string;
  servers: EpisodeServer[];
  serverIndex: number;
  episodeIndex: number;
  currentEpisodeName: string | null;
  currentEpisodeSlug: string;
  prevHref: string | null;
  nextHref: string | null;
  lightsOut: boolean;
  onToggleLightsOut: () => void;
  onOpenCreateRoom: () => void;
  noticeText: string;
  serverNodes: ServerNodeConfig[];
  onSwitchProvider?: (providerCode: string) => void;
  switchingProvider?: string | null;
}

const TOOL_BTN_CLS =
  "motion-btn inline-flex h-9 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-border bg-chip px-2.5 text-xs font-medium text-fg transition hover:border-brand/40 hover:bg-chip-hover sm:h-10 sm:gap-2 sm:px-4 sm:text-sm";
const TOOL_BTN_DISABLED_CLS =
  "inline-flex h-9 shrink-0 cursor-not-allowed items-center gap-1 whitespace-nowrap rounded-full border border-border bg-chip px-2.5 text-xs font-medium text-muted opacity-45 sm:h-10 sm:gap-2 sm:px-4 sm:text-sm";

function EpisodeStepControl({
  href,
  label,
  mobileLabel,
  icon,
  iconAfter = false,
}: {
  href: string | null;
  label: string;
  mobileLabel: string;
  icon: ReactNode;
  iconAfter?: boolean;
}) {
  const inner = (
    <>
      {!iconAfter && icon}
      <span className="hidden sm:inline">{label}</span>
      <span className="sm:hidden">{mobileLabel}</span>
      {iconAfter && icon}
    </>
  );
  return href ? (
    <Link href={href} aria-label={label} title={label} className={TOOL_BTN_CLS}>
      {inner}
    </Link>
  ) : (
    <button type="button" disabled aria-label={label} title={label} className={TOOL_BTN_DISABLED_CLS}>
      {inner}
    </button>
  );
}

function resolveEpisodeSlugOnServer(server: EpisodeServer, currentEpSlug: string, currentEpIndex: number): string {
  const matchedIdx = server.episodes.findIndex((ep, idx) => episodeSlugOf(ep, idx) === currentEpSlug);
  if (matchedIdx >= 0) return episodeSlugOf(server.episodes[matchedIdx], matchedIdx);
  const clamped = Math.min(Math.max(0, currentEpIndex), server.episodes.length - 1);
  return episodeSlugOf(server.episodes[clamped], clamped);
}

/**
 * Thanh cong cu thao tac nhanh (chuyen tap, tat den, xem chung, luu, bao loi)
 * va hang chon Server dong bo voi cau hinh Admin ngay duoi khung Player.
 */
export function WatchControlsBar({
  movie,
  displayMovieName,
  servers,
  serverIndex,
  episodeIndex,
  currentEpisodeName,
  currentEpisodeSlug,
  prevHref,
  nextHref,
  lightsOut,
  onToggleLightsOut,
  onOpenCreateRoom,
  noticeText,
  serverNodes,
  onSwitchProvider,
  switchingProvider = null,
}: WatchControlsBarProps) {
  const activeServerNodes = useMemo(() => {
    const shortLabelMap = new Map<string, string>(PROVIDERS.map((item) => [item.code, item.shortLabel]));
    if (serverNodes.length === 0) {
      return PROVIDERS.map((item) => ({ code: item.code as string, label: item.shortLabel }));
    }
    const filtered = serverNodes
      .filter((node) => node.enabled !== false && isCleanProviderCode(node.code))
      .slice()
      .sort((a, b) => b.priority - a.priority || a.code.localeCompare(b.code))
      .map((node, index) => {
        const code = node.code.trim().toLowerCase();
        const raw = node.label?.trim() || shortLabelMap.get(code) || code;
        const clean = neutralServerLabel(raw, index);
        const mapped = shortLabelMap.get(code);
        const label =
          mapped && clean.startsWith("Bản phát #") && !raw.toLowerCase().includes("bản phát")
            ? mapped
            : clean;
        return { code, label };
      });
    return filtered.length > 0
      ? filtered
      : PROVIDERS.map((item) => ({ code: item.code as string, label: item.shortLabel }));
  }, [serverNodes]);

  return (
    <div className="mt-3 space-y-3">
      {noticeText && (
        <div className="flex items-center gap-2.5 rounded-xl border border-sky-400/35 bg-sky-500/10 px-4 py-2.5 text-xs font-medium text-fg">
          <span className="shrink-0 rounded-full bg-gradient-to-r from-sky-400 to-blue-600 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-sm shadow-blue-500/25">
            Thông báo
          </span>
          <p className="min-w-0 flex-1 leading-relaxed">{noticeText}</p>
        </div>
      )}

      {/* Thanh cong cu 1 hang duoi Player, vua khit 360px tren mobile */}
      <div className="flex items-center justify-between gap-1.5 sm:gap-2 md:flex-wrap md:justify-start">
        <div className="flex items-center gap-1.5 sm:gap-2 md:contents">
          <EpisodeStepControl
            href={prevHref}
            label="Tập trước"
            mobileLabel="Trước"
            icon={<PreviousEpisodeIcon width={16} height={16} className="shrink-0" />}
          />
          <EpisodeStepControl
            href={nextHref}
            label="Tập sau"
            mobileLabel="Sau"
            icon={<NextEpisodeIcon width={16} height={16} className="shrink-0" />}
            iconAfter
          />
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 md:contents">
          <button
            type="button"
            onClick={onToggleLightsOut}
            aria-pressed={lightsOut}
            aria-label={lightsOut ? "Bật đèn" : "Tắt đèn"}
            title={lightsOut ? "Bật đèn" : "Tắt đèn"}
            className={`inline-flex size-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border text-sm font-medium transition sm:h-10 sm:w-auto sm:px-4 ${
              lightsOut
                ? "border-brand bg-brand font-semibold text-brand-fg shadow-sm"
                : "border-border bg-chip text-fg hover:border-brand/40 hover:bg-chip-hover"
            }`}
          >
            {lightsOut ? (
              <SunIcon width={16} height={16} className="shrink-0" />
            ) : (
              <MoonIcon width={16} height={16} className="shrink-0" />
            )}
            <span className="hidden sm:inline">{lightsOut ? "Bật đèn" : "Tắt đèn"}</span>
          </button>

          <button
            type="button"
            onClick={onOpenCreateRoom}
            aria-label="Xem chung"
            title="Xem chung"
            className="motion-btn inline-flex size-9 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-sky-400/50 bg-sky-500/20 text-sm font-semibold text-sky-300 transition hover:bg-sky-500/30 sm:h-10 sm:w-auto sm:px-4"
          >
            <ThinWatchTogetherIcon width={17} height={17} className="shrink-0 text-sky-400" />
            <span className="hidden sm:inline">Xem chung</span>
          </button>

          <SaveButton
            movie={movie}
            variant="pill"
            compactMobile
            className="h-9! shrink-0 whitespace-nowrap sm:h-10!"
          />

          <ReportErrorModalButton
            provider={movie.provider}
            slug={movie.slug}
            movieName={displayMovieName}
            serverIndex={serverIndex}
            episodeName={currentEpisodeName}
            compactMobile
            className="h-9! sm:h-10!"
          />
        </div>
      </div>

      {/* Hang chon Server va ban phat / ngon ngu dong bo Admin */}
      <section
        id="watch-server-controls"
        aria-label="Chọn máy chủ phát"
        className="seasonal-frost-panel rounded-2xl border border-border bg-surface/80 p-3.5 backdrop-blur-md"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          {servers.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-muted">Bản phát</span>
              {servers.map((server, idx) => {
                const active = idx === serverIndex;
                const href = watchEpisodeHref({
                  slug: movie.slug,
                  episodeSlug: resolveEpisodeSlugOnServer(server, currentEpisodeSlug, episodeIndex),
                  provider: movie.provider,
                  serverIndex: idx,
                });
                return (
                  <Link
                    key={`${server.serverName}-${idx}`}
                    href={href}
                    aria-current={active ? "true" : undefined}
                    className={`inline-flex h-10 items-center whitespace-nowrap rounded-full border px-3.5 text-xs transition ${
                      active
                        ? "border-sky-400 bg-gradient-to-r from-sky-500 to-blue-600 font-bold text-white shadow-sm shadow-blue-500/25"
                        : "border-border bg-chip font-medium text-fg hover:border-sky-400/45 hover:bg-chip-hover"
                    }`}
                  >
                    {neutralServerLabel(server.serverName, idx)}
                  </Link>
                );
              })}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted">Máy chủ phát</span>
            {activeServerNodes.map((node) => {
              const active = node.code === (movie.provider || "").toLowerCase();
              const isSwitching = switchingProvider === node.code;
              const searchHref =
                node.code === PUBLIC_DEFAULT_PROVIDER
                  ? `/tim-kiem?keyword=${encodeURIComponent(movie.name)}`
                  : `/tim-kiem?keyword=${encodeURIComponent(movie.name)}&${PROVIDER_PARAM}=${encodeURIComponent(node.code)}`;
              return active ? (
                <span key={node.code} aria-current="true" className="inline-flex h-9 items-center whitespace-nowrap rounded-full border border-sky-400 bg-blue-600 px-3 text-xs font-bold text-white shadow-sm shadow-blue-500/25">
                  {node.label}
                </span>
              ) : (
                <Link
                  key={node.code}
                  href={searchHref}
                  onClick={(event) => {
                    if (!onSwitchProvider) return;
                    event.preventDefault();
                    onSwitchProvider(node.code);
                  }}
                  aria-disabled={Boolean(switchingProvider)}
                  title={`Chuyển sang ${node.label} cho "${movie.name}"`}
                  className={`motion-btn inline-flex h-9 items-center whitespace-nowrap rounded-full border border-border bg-chip px-3 text-xs font-medium text-fg/85 transition hover:border-brand/40 hover:bg-chip-hover ${
                    isSwitching ? "opacity-60" : ""
                  }`}
                >
                  {isSwitching ? `Đang chuyển ${node.label}…` : node.label}
                </Link>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
