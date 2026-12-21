"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { CheckIcon } from "@/components/ui/icons";
import type { AdStripProfile } from "@/lib/ad-strip-config";

import { AdminApiError, getHlsRules, saveHlsRules } from "../shared/admin-api";
import { hasAdminPerm, type AdStripConfig, type AdminAuthUser } from "../shared/admin-types";
import { CLIENT_DEFAULT_AD_STRIP_CONFIG } from "../shared/cms-streaming-types";

interface HlsRulesPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

interface HlsTextDraft {
  blockedDomains: string;
  adKeywords: string;
  adUrlRegexes: string;
  convertHostMarkers: string;
  providerDisclosures: string;
}

function toTextDraft(cfg: AdStripConfig): HlsTextDraft {
  return {
    blockedDomains: cfg.blockedDomains.join("\n"),
    adKeywords: cfg.adKeywords.join(", "),
    adUrlRegexes: cfg.adUrlRegexes.join("\n"),
    convertHostMarkers: cfg.convertHostMarkers.join(", "),
    providerDisclosures: cfg.providerDisclosures.join(", "),
  };
}

function splitTokens(raw: string, byLineOnly = false): string[] {
  const re = byLineOnly ? /\r?\n/ : /\r?\n|,/;
  return raw
    .split(re)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function HlsRulesPanel({ user, round, onNotify }: HlsRulesPanelProps) {
  const [rules, setRules] = useState<AdStripConfig | null>(null);
  const [text, setText] = useState<HlsTextDraft>(() =>
    toTextDraft(CLIENT_DEFAULT_AD_STRIP_CONFIG),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const canEdit = hasAdminPerm(user, "streaming", "edit");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const data = await getHlsRules();
        if (cancelled) return;
        setRules(data);
        setText(toTextDraft(data));
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được rule lọc HLS.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const invalidRegexes = useMemo(() => {
    const lines = splitTokens(text.adUrlRegexes, true);
    const invalid: string[] = [];
    for (const line of lines) {
      try {
        new RegExp(line);
      } catch {
        invalid.push(line);
      }
    }
    return invalid;
  }, [text.adUrlRegexes]);

  const patchRules = useCallback((next: Partial<AdStripConfig>) => {
    setRules((prev) => (prev ? { ...prev, ...next } : prev));
  }, []);

  const handleSave = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!rules || !canEdit || saving) return;
      if (invalidRegexes.length > 0) {
        onNotify("err", `Biểu thức Regex không hợp lệ: ${invalidRegexes[0]}`);
        return;
      }

      setSaving(true);
      try {
        const payload: AdStripConfig = {
          ...rules,
          blockedDomains: splitTokens(text.blockedDomains),
          adKeywords: splitTokens(text.adKeywords),
          adUrlRegexes: splitTokens(text.adUrlRegexes, true),
          convertHostMarkers: splitTokens(text.convertHostMarkers),
          providerDisclosures: splitTokens(text.providerDisclosures),
        };
        const saved = await saveHlsRules(payload);
        setRules(saved);
        setText(toTextDraft(saved));
        broadcastLiveConfigSync();
        onNotify("ok", "Đã lưu toàn bộ 13 cấu hình Rule lọc quảng cáo HLS.");
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Lỗi lưu rule lọc HLS.");
      } finally {
        setSaving(false);
      }
    },
    [canEdit, invalidRegexes, onNotify, rules, saving, text],
  );

  if (error) {
    return (
      <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
        {error}
      </p>
    );
  }

  if (!rules) {
    return <div className="skeleton h-64 rounded-2xl" />;
  }

  const maxManifestKb = Math.round(rules.maxManifestBytes / 1024);

  return (
    <form
      onSubmit={handleSave}
      className="space-y-5 rounded-2xl border border-border bg-surface/85 p-5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="flex items-center gap-2.5 text-sm font-bold text-fg">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={rules.enabled}
            onChange={(e) => patchRules({ enabled: e.target.checked })}
          />
          <span>Bật bộ lọc xoá quảng cáo M3U8 (`enabled`)</span>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={rules.profile}
            disabled={!canEdit}
            onChange={(e) => patchRules({ profile: e.target.value as AdStripProfile })}
            className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
          >
            <option value="auto">Tự động (`auto`)</option>
            <option value="kkphim">Chuẩn Server #1 (`kkphim`)</option>
            <option value="kkphim_strict">Chuẩn Server #1 Nâng cao (`kkphim_strict`)</option>
            <option value="aggressive">Mạnh (`aggressive`)</option>
            <option value="none">Tắt lọc (`none`)</option>
          </select>

          {canEdit && (
            <button
              type="submit"
              disabled={saving || invalidRegexes.length > 0}
              className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
            >
              <CheckIcon width={14} height={14} />
              <span>{saving ? "Đang lưu…" : "Lưu rule lọc HLS"}</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="block">
          <span className="text-muted">Timeout tải manifest (ms · 1000–30000)</span>
          <input
            type="number"
            min={1000}
            max={30000}
            disabled={!canEdit}
            value={rules.timeoutMs}
            onChange={(e) => patchRules({ timeoutMs: Number(e.target.value) || 5500 })}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>

        <label className="block">
          <span className="text-muted">
            Kích thước manifest tối đa (bytes · ~{maxManifestKb.toLocaleString("vi-VN")} KB)
          </span>
          <input
            type="number"
            min={65536}
            max={10485760}
            step={65536}
            disabled={!canEdit}
            value={rules.maxManifestBytes}
            onChange={(e) => patchRules({ maxManifestBytes: Number(e.target.value) || 2097152 })}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>

        <label className="block">
          <span className="text-muted">Thời lượng tối đa 1 khối QC (giây · 5–600)</span>
          <input
            type="number"
            min={5}
            max={600}
            disabled={!canEdit}
            value={rules.maxAdGroupSeconds}
            onChange={(e) => patchRules({ maxAdGroupSeconds: Number(e.target.value) || 120 })}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>

        <label className="block">
          <span className="text-muted">Số segment tối đa 1 khối QC (1–300)</span>
          <input
            type="number"
            min={1}
            max={300}
            disabled={!canEdit}
            value={rules.maxAdGroupSegments}
            onChange={(e) => patchRules({ maxAdGroupSegments: Number(e.target.value) || 60 })}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>

        <label className="block">
          <span className="text-muted">Tỷ lệ luồng chính (`dominantRatio` 0.3–0.95)</span>
          <input
            type="number"
            min={0.3}
            max={0.95}
            step={0.05}
            disabled={!canEdit}
            value={rules.dominantRatio}
            onChange={(e) => patchRules({ dominantRatio: Number(e.target.value) || 0.6 })}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>

        <label className="block">
          <span className="text-muted">Tỷ lệ cắt bỏ tối đa (`maxRemovedRatio` 0.05–0.9)</span>
          <input
            type="number"
            min={0.05}
            max={0.9}
            step={0.05}
            disabled={!canEdit}
            value={rules.maxRemovedRatio}
            onChange={(e) => patchRules({ maxRemovedRatio: Number(e.target.value) || 0.45 })}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-muted">Domain chặn quảng cáo (`blockedDomains`, mỗi dòng 1 domain)</span>
          <textarea
            rows={3}
            disabled={!canEdit}
            value={text.blockedDomains}
            onChange={(e) => setText((prev) => ({ ...prev, blockedDomains: e.target.value }))}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg"
          />
        </label>

        <label className="block">
          <span className="text-muted">Regex URL quảng cáo (`adUrlRegexes`, mỗi dòng 1 biểu thức)</span>
          <textarea
            rows={3}
            disabled={!canEdit}
            value={text.adUrlRegexes}
            onChange={(e) => setText((prev) => ({ ...prev, adUrlRegexes: e.target.value }))}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg"
          />
          {invalidRegexes.length > 0 && (
            <span className="mt-1 block text-[11px] text-red-300">
              Regex lỗi cú pháp: {invalidRegexes[0]}
            </span>
          )}
        </label>

        <label className="block sm:col-span-2">
          <span className="text-muted">Từ khoá chặn (`adKeywords`, phân cách dấu phẩy hoặc xuống dòng)</span>
          <textarea
            rows={3}
            disabled={!canEdit}
            value={text.adKeywords}
            onChange={(e) => setText((prev) => ({ ...prev, adKeywords: e.target.value }))}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg"
          />
        </label>

        <label className="block">
          <span className="text-muted">Host Markers chuyển đổi (`convertHostMarkers`)</span>
          <textarea
            rows={2}
            disabled={!canEdit}
            value={text.convertHostMarkers}
            onChange={(e) => setText((prev) => ({ ...prev, convertHostMarkers: e.target.value }))}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg"
          />
        </label>

        <label className="block">
          <span className="text-muted">Provider Disclosures (`providerDisclosures`)</span>
          <textarea
            rows={2}
            disabled={!canEdit}
            value={text.providerDisclosures}
            onChange={(e) => setText((prev) => ({ ...prev, providerDisclosures: e.target.value }))}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg"
          />
        </label>
      </div>
    </form>
  );
}
