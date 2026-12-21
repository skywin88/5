"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { CloseIcon, TrashIcon } from "@/components/ui/icons";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { getCommunityFilters, saveCommunityFilters } from "../shared/community-api";
import type { CommunityFilterConfig } from "../shared/community-types";

interface RegexFilterPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

const DEFAULT_FILTERS: CommunityFilterConfig = {
  autoModeration: true,
  requireApproval: false,
  blockLinks: true,
  blockedKeywords: [],
  regexPatterns: [],
};

const URL_PATTERN =
  /(https?:\/\/\S+|www\.\S+|\b[a-z0-9-]+\.(com|net|org|vn|io|xyz|club|info|top|site|vip|me|tv)\b)/i;

function compileRegexSafe(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, "iu");
  } catch {
    try {
      return new RegExp(pattern, "i");
    } catch {
      return null;
    }
  }
}

export function RegexFilterPanel({ user, round, onNotify }: RegexFilterPanelProps) {
  const [config, setConfig] = useState<CommunityFilterConfig>(DEFAULT_FILTERS);
  const [loaded, setLoaded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keywordInput, setKeywordInput] = useState("");
  const [regexInput, setRegexInput] = useState("");
  const [regexError, setRegexError] = useState<string | null>(null);
  const [testInput, setTestInput] = useState("");

  const canEdit = hasAdminPerm(user, "rooms", "edit");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const data = await getCommunityFilters();
        if (cancelled) return;
        setConfig({
          autoModeration: Boolean(data.autoModeration),
          requireApproval: Boolean(data.requireApproval),
          blockLinks: Boolean(data.blockLinks),
          blockedKeywords: Array.isArray(data.blockedKeywords) ? data.blockedKeywords : [],
          regexPatterns: Array.isArray(data.regexPatterns) ? data.regexPatterns : [],
        });
        setLoaded(true);
        setDirty(false);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setLoaded(true);
          setError(err instanceof Error ? err.message : "Không tải được cấu hình bộ lọc.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const updateSwitch = useCallback(
    (key: "autoModeration" | "requireApproval" | "blockLinks", value: boolean) => {
      if (!canEdit) return;
      setConfig((prev) => ({ ...prev, [key]: value }));
      setDirty(true);
    },
    [canEdit],
  );

  const handleAddKeywords = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit) return;
      const incoming = keywordInput.split(/[,;\r\n]+/).map((s) => s.trim()).filter(Boolean);
      if (incoming.length === 0) return;

      setConfig((prev) => {
        const seen = new Set(prev.blockedKeywords.map((k) => k.toLowerCase()));
        const additions = incoming.filter((k) => {
          const low = k.toLowerCase();
          if (seen.has(low)) return false;
          seen.add(low);
          return true;
        });
        return { ...prev, blockedKeywords: [...prev.blockedKeywords, ...additions] };
      });
      setKeywordInput("");
      setDirty(true);
    },
    [canEdit, keywordInput],
  );

  const removeKeyword = useCallback(
    (kw: string) => {
      if (!canEdit) return;
      setConfig((prev) => ({
        ...prev,
        blockedKeywords: prev.blockedKeywords.filter((item) => item !== kw),
      }));
      setDirty(true);
    },
    [canEdit],
  );

  const handleAddRegex = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit) return;
      const trimmed = regexInput.trim();
      if (!trimmed) return;
      if (!compileRegexSafe(trimmed)) {
        setRegexError("Biểu thức Regex không hợp lệ, vui lòng kiểm tra lại cú pháp.");
        return;
      }
      setRegexError(null);
      setConfig((prev) =>
        prev.regexPatterns.includes(trimmed)
          ? prev
          : { ...prev, regexPatterns: [...prev.regexPatterns, trimmed] },
      );
      setRegexInput("");
      setDirty(true);
    },
    [canEdit, regexInput],
  );

  const removeRegex = useCallback(
    (pattern: string) => {
      if (!canEdit) return;
      setConfig((prev) => ({
        ...prev,
        regexPatterns: prev.regexPatterns.filter((item) => item !== pattern),
      }));
      setDirty(true);
    },
    [canEdit],
  );

  const handleSaveAll = useCallback(async () => {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      const saved = await saveCommunityFilters(config);
      setConfig(saved);
      setDirty(false);
      onNotify("ok", "Đã lưu bộ lọc tự động & danh sách Regex cộng đồng.");
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được bộ lọc.");
    } finally {
      setSaving(false);
    }
  }, [canEdit, config, onNotify, saving]);

  const testResult = useMemo(() => {
    const sample = testInput.trim();
    if (!sample) return null;
    const hits: string[] = [];
    if (config.blockLinks) {
      const urlMatch = sample.match(URL_PATTERN);
      if (urlMatch) hits.push(`Chặn liên kết: "${urlMatch[0]}"`);
    }
    const lowerSample = sample.toLowerCase();
    for (const kw of config.blockedKeywords) {
      if (kw && lowerSample.includes(kw.toLowerCase())) hits.push(`Từ khoá cấm: "${kw}"`);
    }
    for (const pattern of config.regexPatterns) {
      const re = compileRegexSafe(pattern);
      const match = re ? sample.match(re) : null;
      if (match) hits.push(`Regex /${pattern}/ khớp: "${match[0]}"`);
    }
    return hits;
  }, [config.blockLinks, config.blockedKeywords, config.regexPatterns, testInput]);

  if (!loaded) return <div className="skeleton h-64 rounded-2xl" />;

  return (
    <div className="space-y-5 text-xs">
      {error && (
        <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-red-300">
          {error}
        </p>
      )}

      <section className="space-y-4 rounded-2xl border border-border bg-surface/85 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-fg">Công tắc Kiểm duyệt Tự động</h3>
            <p className="mt-0.5 text-muted">
              Áp dụng cho bình luận phim và chat trong phòng Xem Chung khi bật tự động lọc.
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAll()}
              className={`rounded-full px-4 py-2 font-bold transition disabled:opacity-45 ${
                dirty
                  ? "bg-brand text-brand-fg shadow-md shadow-brand/20 hover:brightness-110"
                  : "border border-border bg-chip text-fg hover:border-brand/50"
              }`}
            >
              {saving ? "Đang lưu…" : dirty ? "Lưu thay đổi bộ lọc *" : "Lưu cấu hình bộ lọc"}
            </button>
          )}
        </div>

        <div className="grid gap-3 md:grid-cols-3">
          {(
            [
              ["autoModeration", "Bật kiểm duyệt tự động", "Tự động gắn cờ spam/ẩn nội dung vi phạm từ khoá hoặc Regex."],
              ["requireApproval", "Yêu cầu duyệt trước khi hiện", "Mọi bình luận mới sẽ vào hàng đợi Chờ duyệt (pending)."],
              ["blockLinks", "Chặn liên kết URL lạ", "Tự động chặn bình luận chứa http://, https:// hoặc tên miền spam."],
            ] as const
          ).map(([key, title, desc]) => (
            <label key={key} className="flex items-start gap-2.5 rounded-xl border border-border bg-canvas/55 p-3">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={config[key]}
                onChange={(e) => updateSwitch(key, e.target.checked)}
                className="mt-0.5"
              />
              <div>
                <p className="font-semibold text-fg">{title}</p>
                <p className="mt-0.5 text-[11px] text-muted">{desc}</p>
              </div>
            </label>
          ))}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="space-y-3 rounded-2xl border border-border bg-surface/85 p-5">
          <div>
            <h3 className="text-sm font-bold text-fg">
              Từ khoá cấm ({config.blockedKeywords.length})
            </h3>
            <p className="mt-0.5 text-muted">
              Nhập từng từ hoặc nhiều từ cách nhau bằng dấu phẩy (không phân biệt hoa thường).
            </p>
          </div>
          {canEdit && (
            <form onSubmit={handleAddKeywords} className="flex gap-2">
              <input
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                placeholder="vd: web-ca-cuoc, spam link..."
                className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60"
              />
              <button
                type="submit"
                disabled={!keywordInput.trim()}
                className="rounded-xl bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
              >
                Thêm
              </button>
            </form>
          )}
          {config.blockedKeywords.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-muted">
              Chưa có từ khoá cấm nào.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {config.blockedKeywords.map((kw) => (
                <span
                  key={kw}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1 text-[11px] font-medium text-fg"
                >
                  <span>{kw}</span>
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={`Xoá từ khoá ${kw}`}
                      onClick={() => removeKeyword(kw)}
                      className="text-muted hover:text-red-400"
                    >
                      <CloseIcon width={12} height={12} />
                    </button>
                  )}
                </span>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3 rounded-2xl border border-border bg-surface/85 p-5">
          <div>
            <h3 className="text-sm font-bold text-fg">
              Biểu thức Regex chặn nâng cao ({config.regexPatterns.length})
            </h3>
            <p className="mt-0.5 text-muted">
              Kiểm tra cú pháp trực tiếp trước khi thêm vào danh sách lọc.
            </p>
          </div>
          {canEdit && (
            <form onSubmit={handleAddRegex} className="space-y-1.5">
              <div className="flex gap-2">
                <input
                  value={regexInput}
                  onChange={(e) => {
                    setRegexInput(e.target.value);
                    setRegexError(null);
                  }}
                  placeholder="vd: (t\.me|telegram\.me)\/[a-z0-9_]+"
                  className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg outline-none focus:border-brand/60"
                />
                <button
                  type="submit"
                  disabled={!regexInput.trim()}
                  className="rounded-xl bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
                >
                  Thêm Regex
                </button>
              </div>
              {regexError && <p className="text-[11px] text-red-400">{regexError}</p>}
            </form>
          )}
          {config.regexPatterns.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-muted">
              Chưa có mẫu Regex nào.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {config.regexPatterns.map((pattern) => (
                <li
                  key={pattern}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border bg-canvas/60 px-3 py-2 font-mono text-[11px] text-fg"
                >
                  <span className="min-w-0 break-all">{pattern}</span>
                  {canEdit && (
                    <button
                      type="button"
                      aria-label={`Xoá Regex ${pattern}`}
                      onClick={() => removeRegex(pattern)}
                      className="shrink-0 rounded p-1 text-muted hover:text-red-400"
                    >
                      <TrashIcon width={13} height={13} />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="space-y-3 rounded-2xl border border-border bg-surface/85 p-5">
        <div>
          <h3 className="text-sm font-bold text-fg">Thử bộ lọc ngay (Kiểm tra trực tiếp)</h3>
          <p className="mt-0.5 text-muted">
            Nhập nội dung mẫu để kiểm tra xem bộ lọc hiện tại có chặn hay gắn cờ hay không.
          </p>
        </div>
        <textarea
          rows={2}
          value={testInput}
          onChange={(e) => setTestInput(e.target.value)}
          placeholder="Nhập nội dung mẫu để thử nghiệm với công tắc chặn link, từ khoá và Regex ở trên..."
          className="w-full rounded-xl border border-border bg-canvas px-3.5 py-2.5 text-xs text-fg outline-none focus:border-brand/60"
        />
        {testResult && (
          <div
            className={`rounded-xl border p-3 ${
              testResult.length > 0
                ? "border-red-500/40 bg-red-500/10 text-red-200"
                : config.requireApproval
                  ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                  : "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
            }`}
          >
            {testResult.length > 0 ? (
              <div className="space-y-1">
                <p className="font-bold">
                  {config.autoModeration
                    ? "Bị chặn / gắn cờ tự động bởi bộ lọc:"
                    : "Khớp quy tắc vi phạm (lưu ý: đang tắt công tắc Kiểm duyệt tự động):"}
                </p>
                <ul className="list-disc pl-5 text-[11px]">
                  {testResult.map((hit) => (
                    <li key={hit}>{hit}</li>
                  ))}
                </ul>
              </div>
            ) : config.requireApproval ? (
              <p className="font-semibold">
                Không vi phạm từ cấm, nhưng nội dung sẽ vào hàng chờ duyệt thủ công (`requireApproval`).
              </p>
            ) : (
              <p className="font-semibold">
                Hợp lệ — Không khớp bất kỳ từ cấm, liên kết hay Regex nào.
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
