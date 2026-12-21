"use client";

import { useCallback, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { CloseIcon } from "@/components/ui/icons";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { FlameAlertIcon, ShieldIcon } from "../shared/AdminIcons";
import { saveFirewallConfig } from "../shared/ops-monetization-api";
import type { FirewallConfig, OpsOverview } from "../shared/ops-monetization-types";

interface FirewallPanelProps {
  user: AdminAuthUser;
  overview: OpsOverview | null;
  error: string | null;
  onSaved: (nextFirewall: FirewallConfig) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

const PRESET_COUNTRIES = [
  { code: "CN", label: "CN (Trung Quốc)" },
  { code: "RU", label: "RU (Nga)" },
  { code: "KP", label: "KP (Triều Tiên)" },
  { code: "BY", label: "BY (Belarus)" },
  { code: "IR", label: "IR (Iran)" },
];

export function FirewallPanel({ user, overview, error, onSaved, onNotify }: FirewallPanelProps) {
  if (error) {
    return (
      <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
        {error}
      </div>
    );
  }
  if (!overview) return <div className="skeleton h-80 rounded-2xl" />;
  return (
    <FirewallForm
      key={JSON.stringify(overview.firewall)}
      user={user}
      initial={overview.firewall}
      onSaved={onSaved}
      onNotify={onNotify}
    />
  );
}

function parseWhitelistText(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(/[\n,]+/)) {
    const trimmed = part.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function FirewallForm({
  user,
  initial,
  onSaved,
  onNotify,
}: {
  user: AdminAuthUser;
  initial: FirewallConfig;
  onSaved: (nextFirewall: FirewallConfig) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}) {
  const [form, setForm] = useState<FirewallConfig>(() => ({
    ...initial,
    maxReqPerMin: Math.max(10, Math.min(600, initial.maxReqPerMin || 120)),
    blockedCountries: [...(initial.blockedCountries ?? [])],
    blockHotlinkDomains: [...(initial.blockHotlinkDomains ?? [])],
    antiDevToolsEnabled: Boolean(initial.antiDevToolsEnabled),
    maxDevToolsStrikes: Math.max(3, Math.min(20, initial.maxDevToolsStrikes || 5)),
    antiDevToolsWhitelistIps: [...(initial.antiDevToolsWhitelistIps ?? [])],
  }));
  const [whitelistText, setWhitelistText] = useState(() =>
    (initial.antiDevToolsWhitelistIps ?? []).join("\n"),
  );
  const [countryInput, setCountryInput] = useState("");
  const [domainInput, setDomainInput] = useState("");
  const [saving, setSaving] = useState(false);

  const canEdit = hasAdminPerm(user, "system", "edit");

  const toggleCountry = useCallback(
    (code: string) => {
      if (!canEdit) return;
      const norm = code.trim().toUpperCase().slice(0, 2);
      if (!/^[A-Z]{2}$/.test(norm)) return;
      setForm((prev) => ({
        ...prev,
        blockedCountries: prev.blockedCountries.includes(norm)
          ? prev.blockedCountries.filter((c) => c !== norm)
          : [...prev.blockedCountries, norm],
      }));
    },
    [canEdit],
  );

  const handleAddCountry = useCallback(() => {
    const norm = countryInput.trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);
    if (norm.length !== 2) {
      onNotify("err", "Mã quốc gia ISO gồm đúng 2 ký tự chữ (ví dụ: CN, RU, KP).");
      return;
    }
    setForm((prev) => ({
      ...prev,
      blockedCountries: prev.blockedCountries.includes(norm)
        ? prev.blockedCountries
        : [...prev.blockedCountries, norm],
    }));
    setCountryInput("");
  }, [countryInput, onNotify]);

  const handleAddDomain = useCallback(() => {
    const clean = domainInput.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!clean) return;
    setForm((prev) => ({
      ...prev,
      blockHotlinkDomains: prev.blockHotlinkDomains.includes(clean)
        ? prev.blockHotlinkDomains
        : [...prev.blockHotlinkDomains, clean],
    }));
    setDomainInput("");
  }, [domainInput]);

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit || saving) return;
      setSaving(true);
      try {
        const parsedWhitelist = parseWhitelistText(whitelistText);
        const saved = await saveFirewallConfig({
          ...form,
          maxReqPerMin: Math.max(10, Math.min(600, Math.round(Number(form.maxReqPerMin) || 120))),
          blockedCountries: form.blockedCountries.map((c) => c.trim().toUpperCase()).filter(Boolean),
          blockHotlinkDomains: form.blockHotlinkDomains.map((d) => d.trim().toLowerCase()).filter(Boolean),
          antiDevToolsEnabled: Boolean(form.antiDevToolsEnabled),
          maxDevToolsStrikes: Math.max(
            3,
            Math.min(20, Math.round(Number(form.maxDevToolsStrikes) || 5)),
          ),
          antiDevToolsWhitelistIps: parsedWhitelist,
        });
        setForm({
          ...saved,
          blockedCountries: [...(saved.blockedCountries ?? [])],
          blockHotlinkDomains: [...(saved.blockHotlinkDomains ?? [])],
          antiDevToolsEnabled: Boolean(saved.antiDevToolsEnabled),
          maxDevToolsStrikes: Math.max(3, Math.min(20, saved.maxDevToolsStrikes || 5)),
          antiDevToolsWhitelistIps: [...(saved.antiDevToolsWhitelistIps ?? [])],
        });
        setWhitelistText((saved.antiDevToolsWhitelistIps ?? []).join("\n"));
        onSaved(saved);
        broadcastLiveConfigSync();
        onNotify(
          "ok",
          saved.underAttackMode
            ? "Đã lưu Tường lửa & bật Chế độ Chống Tấn Công khẩn cấp."
            : "Đã lưu cấu hình Tường lửa & Anti-Bot.",
        );
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được cấu hình Tường lửa.");
      } finally {
        setSaving(false);
      }
    },
    [canEdit, form, onNotify, onSaved, saving, whitelistText],
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-5 text-xs">
      <div
        className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-5 transition ${
          form.underAttackMode
            ? "border-red-500/60 bg-gradient-to-r from-red-500/18 via-amber-500/12 to-surface"
            : "border-border bg-surface/80"
        }`}
      >
        <div className="flex items-start gap-3">
          <span
            className={`grid size-11 shrink-0 place-items-center rounded-xl ${
              form.underAttackMode
                ? "bg-red-500/25 text-red-300 ring-1 ring-red-400/50"
                : "bg-amber-500/15 text-amber-300"
            }`}
          >
            <FlameAlertIcon width={22} height={22} />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-fg">Chế độ Khẩn cấp (Under-Attack Mode)</h2>
              {form.underAttackMode && (
                <span className="rounded-full bg-red-500 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-white">
                  Đang kích hoạt
                </span>
              )}
            </div>
            <p className="mt-0.5 text-muted">
              {form.underAttackMode
                ? "CẢNH BÁO: Hệ thống đang siết chặt ngưỡng kết nối, ưu tiên bảo vệ DDoS và phát tín hiệu Live Config Sync."
                : "Bật nhanh khi hệ thống bị flood request, DDoS hoặc bot tấn công diện rộng."}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={!canEdit}
          aria-pressed={form.underAttackMode}
          onClick={() => setForm((p) => ({ ...p, underAttackMode: !p.underAttackMode }))}
          className={`rounded-full px-4 py-2 font-bold transition disabled:opacity-45 ${
            form.underAttackMode
              ? "bg-red-500 text-white shadow-lg shadow-red-500/25 hover:bg-red-400"
              : "border border-amber-500/45 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
          }`}
        >
          {form.underAttackMode ? "Tắt Under-Attack" : "Bật khẩn cấp"}
        </button>
      </div>

      <div className="grid gap-5 rounded-2xl border border-border bg-surface/80 p-6 md:grid-cols-2">
        <div className="space-y-4">
          <div className="flex items-center gap-2.5">
            <ShieldIcon width={18} height={18} className="text-brand" />
            <h3 className="text-sm font-bold text-fg">Giới hạn tần suất (Rate Limit)</h3>
          </div>
          <label className="flex items-center justify-between rounded-xl border border-border bg-canvas/60 px-3.5 py-2.5">
            <span className="font-semibold text-fg">Bật giới hạn request theo IP</span>
            <input type="checkbox" disabled={!canEdit} checked={form.rateLimitEnabled} onChange={(e) => setForm((p) => ({ ...p, rateLimitEnabled: e.target.checked }))} />
          </label>
          <div className="rounded-xl border border-border bg-canvas/60 p-3.5">
            <div className="flex items-center justify-between">
              <span className="font-medium text-muted">Ngưỡng tối đa mỗi phút (10–600 req/phút)</span>
              <span className="font-mono text-sm font-bold text-brand">{form.maxReqPerMin} req/p</span>
            </div>
            <div className="mt-2.5 flex items-center gap-3">
              <input type="range" min={10} max={600} step={5} disabled={!canEdit || !form.rateLimitEnabled} value={form.maxReqPerMin} onChange={(e) => setForm((p) => ({ ...p, maxReqPerMin: Number(e.target.value) }))} className="flex-1 accent-[var(--brand)] disabled:opacity-45" />
              <input type="number" min={10} max={600} disabled={!canEdit || !form.rateLimitEnabled} value={form.maxReqPerMin} onChange={(e) => setForm((p) => ({ ...p, maxReqPerMin: Number(e.target.value) }))} className="w-20 rounded-lg border border-border bg-surface px-2.5 py-1 text-center font-mono text-fg disabled:opacity-45" />
            </div>
          </div>
          <label className="flex items-center justify-between rounded-xl border border-border bg-canvas/60 px-3.5 py-2.5">
            <div>
              <span className="block font-semibold text-fg">Chặn Anti-Scraper Bot User-Agent</span>
              <span className="text-[11px] text-muted">Chặn curl, python-requests, scrapy, headless bot.</span>
            </div>
            <input type="checkbox" disabled={!canEdit} checked={form.scraperBlockEnabled} onChange={(e) => setForm((p) => ({ ...p, scraperBlockEnabled: e.target.checked }))} />
          </label>
        </div>

        <div className="space-y-4">
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-fg">Chặn theo Quốc gia / Geo-Block ({form.blockedCountries.length})</h3>
            <div className="flex flex-wrap gap-1.5">
              {PRESET_COUNTRIES.map((item) => {
                const active = form.blockedCountries.includes(item.code);
                return (
                  <button key={item.code} type="button" disabled={!canEdit} onClick={() => toggleCountry(item.code)} className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${active ? "bg-red-500/20 text-red-300 ring-1 ring-red-500/40" : "bg-chip text-muted hover:text-fg"}`}>
                    {item.label}
                  </button>
                );
              })}
            </div>
            {canEdit && (
              <div className="flex gap-2">
                <input maxLength={2} value={countryInput} onChange={(e) => setCountryInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddCountry(); } }} placeholder="Mã ISO 2 ký tự (VD: US, SG)" className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 font-mono uppercase text-fg outline-none focus:border-brand/60" />
                <button type="button" onClick={handleAddCountry} className="shrink-0 rounded-xl bg-chip px-3.5 py-2 font-semibold text-fg hover:bg-chip-hover">+ Chặn mã</button>
              </div>
            )}
            {form.blockedCountries.length > 0 && (
              <div className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-canvas/55 p-2.5">
                {form.blockedCountries.map((code) => (
                  <span key={code} className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-red-300">
                    <span>{code}</span>
                    {canEdit && <button type="button" aria-label={`Bỏ chặn ${code}`} onClick={() => toggleCountry(code)} className="hover:text-white"><CloseIcon width={11} height={11} /></button>}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 border-t border-border pt-3">
            <h3 className="text-sm font-bold text-fg">Chặn Hotlink Domains ({form.blockHotlinkDomains.length})</h3>
            {canEdit && (
              <div className="flex gap-2">
                <input value={domainInput} onChange={(e) => setDomainInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleAddDomain(); } }} placeholder="badsite.com" className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg outline-none focus:border-brand/60" />
                <button type="button" onClick={handleAddDomain} className="shrink-0 rounded-xl bg-chip px-3.5 py-2 font-semibold text-fg hover:bg-chip-hover">+ Chặn domain</button>
              </div>
            )}
            <div className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-canvas/55 p-2.5">
              {form.blockHotlinkDomains.length === 0 ? (
                <span className="text-[11px] text-muted">Chưa có domain bị chặn hotlink.</span>
              ) : (
                form.blockHotlinkDomains.map((domain) => (
                  <span key={domain} className="inline-flex items-center gap-1 rounded-full bg-chip px-2.5 py-0.5 font-mono text-[11px] text-fg">
                    <span>{domain}</span>
                    {canEdit && (
                      <button type="button" aria-label={`Xoá ${domain}`} onClick={() => setForm((p) => ({ ...p, blockHotlinkDomains: p.blockHotlinkDomains.filter((d) => d !== domain) }))} className="text-muted hover:text-red-400">
                        <CloseIcon width={11} height={11} />
                      </button>
                    )}
                  </span>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="space-y-4 rounded-xl border border-border bg-canvas/55 p-4 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-fg">
                  Chống DevTools &amp; Sao chép (Anti-DevTools Shield)
                </h3>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                    form.antiDevToolsEnabled
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-chip text-muted"
                  }`}
                >
                  {form.antiDevToolsEnabled ? "Đang bật" : "Đang tắt"}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-muted">
                Kill Switch tắt/bật nhanh bảo vệ DevTools, sao chép nội dung và tự động khoá IP khi vượt ngưỡng cảnh báo.
              </p>
            </div>

            <button
              type="button"
              disabled={!canEdit}
              aria-pressed={Boolean(form.antiDevToolsEnabled)}
              onClick={() =>
                setForm((p) => ({ ...p, antiDevToolsEnabled: !p.antiDevToolsEnabled }))
              }
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition disabled:opacity-45 ${
                form.antiDevToolsEnabled
                  ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30"
                  : "border border-border bg-surface text-muted hover:text-fg"
              }`}
            >
              {form.antiDevToolsEnabled ? "Tắt Kill Switch" : "Bật Anti-DevTools"}
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-[240px_1fr]">
            <label className="block rounded-xl border border-border bg-surface/75 p-3.5">
              <span className="block font-semibold text-fg">Ngưỡng cảnh báo trước khi Ban IP</span>
              <span className="mt-0.5 block text-[11px] text-muted">
                Số lần vi phạm tối đa (3–20, mặc định 5).
              </span>
              <input
                type="number"
                min={3}
                max={20}
                disabled={!canEdit}
                value={form.maxDevToolsStrikes ?? 5}
                onChange={(e) =>
                  setForm((p) => ({
                    ...p,
                    maxDevToolsStrikes: Number(e.target.value),
                  }))
                }
                className="mt-2.5 w-full rounded-lg border border-border bg-canvas px-3 py-1.5 font-mono text-sm font-bold text-fg outline-none focus:border-brand/60 disabled:opacity-45"
              />
            </label>

            <label className="block rounded-xl border border-border bg-surface/75 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-fg">
                  Whitelist IP miễn kiểm tra ({parseWhitelistText(whitelistText).length})
                </span>
                <span className="text-[11px] text-muted">Mỗi dòng hoặc dấu phẩy một IP / CIDR</span>
              </div>
              <textarea
                rows={3}
                disabled={!canEdit}
                value={whitelistText}
                onChange={(e) => setWhitelistText(e.target.value)}
                placeholder={"127.0.0.1\n192.168.1.0/24\n203.0.113.10"}
                className="mt-2 w-full rounded-lg border border-border bg-canvas px-3 py-2 font-mono text-xs text-fg outline-none focus:border-brand/60 disabled:opacity-45"
              />
            </label>
          </div>
        </div>

        {canEdit && (
          <div className="border-t border-border pt-4 md:col-span-2">
            <button type="submit" disabled={saving} className="rounded-full bg-brand px-5 py-2.5 text-xs font-bold text-brand-fg transition hover:brightness-110 disabled:opacity-45">
              {saving ? "Đang lưu…" : "Lưu & Áp dụng Tường lửa"}
            </button>
          </div>
        )}
      </div>
    </form>
  );
}
