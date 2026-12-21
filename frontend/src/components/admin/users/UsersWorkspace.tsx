"use client";

import { useCallback, useEffect, useState } from "react";

import { SearchIcon } from "@/components/ui/icons";

import { MonetizationWorkspaceTab } from "../monetization/MonetizationWorkspaceTab";
import {
  ackAdminUserIpAlert,
  AdminApiError,
  deleteAdminUser,
  getPersonaRules,
  getUsersSummary,
  listAdminUsers,
  resetAdminUserPassword,
  savePersonaRules,
} from "../shared/admin-api";
import {
  formatElapsedDuration,
  hasAdminPerm,
  type AdminAuthUser,
  type AdminUserSummary,
  type PageMeta,
  type PersonaRules,
  type UsersSubTab,
  type UsersSummaryStats,
} from "../shared/admin-types";
import { IpBanPanel } from "./IpBanPanel";
import { SupportInboxPanel } from "./SupportInboxPanel";
import { UserDetailDrawer } from "./UserDetailDrawer";
import { WarningsManagementPanel } from "./WarningsManagementPanel";

export type { UsersSubTab };
type DirectoryFilter = "all" | "vip" | "free" | "temporary" | "permanent" | "shadowban";

interface UsersWorkspaceProps {
  user: AdminAuthUser;
  round: number;
  usersSummary?: UsersSummaryStats | null;
  requestedSubTab?: UsersSubTab;
  onSubTabChange?: (subTab: UsersSubTab) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function UsersWorkspace({
  user,
  round,
  usersSummary,
  requestedSubTab,
  onSubTabChange,
  onNotify,
  onRefresh,
}: UsersWorkspaceProps) {
  const [localSubTab, setLocalSubTab] = useState<UsersSubTab>(requestedSubTab ?? "directory");
  const subTab = requestedSubTab ?? localSubTab;
  const selectSubTab = useCallback(
    (next: UsersSubTab) => {
      setLocalSubTab(next);
      onSubTabChange?.(next);
    },
    [onSubTabChange],
  );
  const [fetchedSummary, setFetchedSummary] = useState<UsersSummaryStats | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [filter, setFilter] = useState<DirectoryFilter>("all");
  const [page, setPage] = useState(1);
  const [users, setUsers] = useState<AdminUserSummary[] | null>(null);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedShortId, setSelectedShortId] = useState<string | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [rules, setRules] = useState<PersonaRules | null>(null);
  const [rulesBusy, setRulesBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [resetTarget, setResetTarget] = useState<AdminUserSummary | null>(null);
  const [resetPwdInput, setResetPwdInput] = useState("");
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const summary = usersSummary !== undefined ? usersSummary : fetchedSummary;
  const canEditUsers = hasAdminPerm(user, "users", "edit");
  const canDeleteUsers = hasAdminPerm(user, "users", "delete");

  useEffect(() => {
    if (!rulesOpen || rules) return;
    let cancelled = false;
    getPersonaRules()
      .then((data) => {
        if (!cancelled) setRules(data);
      })
      .catch(() => {
        // Bo qua neu loi tam thoi.
      });
    return () => {
      cancelled = true;
    };
  }, [rulesOpen, rules]);

  useEffect(() => {
    if (usersSummary !== undefined) return;
    let cancelled = false;
    async function loadSummary() {
      try {
        const stats = await getUsersSummary();
        if (!cancelled) setFetchedSummary(stats);
      } catch {
        // Bo qua loi thong ke nhanh.
      }
    }
    loadSummary();
    return () => {
      cancelled = true;
    };
  }, [round, usersSummary]);

  useEffect(() => {
    if (subTab !== "directory") return;
    let cancelled = false;

    async function loadDirectory() {
      try {
        const tier = filter === "vip" || filter === "free" ? filter : undefined;
        const banStatus =
          filter === "temporary" || filter === "permanent" || filter === "shadowban"
            ? filter
            : undefined;
        const data = await listAdminUsers({
          q: appliedQuery,
          tier,
          banStatus,
          page,
          size: 20,
        });
        if (cancelled) return;
        setUsers(data.items);
        setMeta(data.meta);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được danh bạ người dùng.");
        }
      }
    }

    loadDirectory();
    return () => {
      cancelled = true;
    };
  }, [appliedQuery, filter, page, round, subTab]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
          {(
            [
              ["directory", "Danh bạ Tài khoản"],
              ["monetization", "Gói VIP & Giftcode"],
              ["ip-bans", `Chặn IP / Subnet${summary ? ` (${summary.blockedIpCount})` : ""}`],
              [
                "support",
                `Hộp thư Hỗ trợ${summary && summary.unreadSupportCount > 0 ? ` (${summary.unreadSupportCount})` : ""}`,
              ],
              [
                "warnings",
                `Cảnh báo Pop-up${summary && summary.warningCount > 0 ? ` (${summary.warningCount})` : ""}`,
              ],
            ] as const
          ).map(([id, label]) => (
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

        {summary && (
          <div className="flex flex-wrap gap-2 text-[11px] text-muted">
            <span className="rounded-full bg-surface px-3 py-1">
              Tổng: <strong className="text-fg">{summary.totalUsers}</strong>
            </span>
            <span className="rounded-full bg-surface px-3 py-1">
              VIP hiệu lực: <strong className="text-brand">{summary.activeVipCount}</strong>
            </span>
            <span className="rounded-full bg-surface px-3 py-1">
              Online (5p): <strong className="text-emerald-400">{summary.onlineRecentCount}</strong>
            </span>
          </div>
        )}
      </div>

      {subTab === "directory" && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/80 p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                setAppliedQuery(searchInput);
              }}
              className="flex min-w-[260px] flex-1 gap-2"
            >
              <div className="relative flex-1">
                <SearchIcon
                  width={15}
                  height={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                />
                <input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Tìm USR-XXXXXX, email, tên hoặc địa chỉ IP..."
                  className="w-full rounded-xl border border-border bg-canvas py-2 pl-9 pr-3 text-xs text-fg outline-none focus:border-brand/60"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-brand px-4 py-2 text-xs font-bold text-brand-fg hover:brightness-110"
              >
                Tìm kiếm
              </button>
            </form>

            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", "Tất cả"],
                  ["vip", "VIP"],
                  ["free", "Free"],
                  ["temporary", "Tạm khoá"],
                  ["permanent", "Khoá vĩnh viễn"],
                  ["shadowban", "Shadowban"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setFilter(id);
                    setPage(1);
                  }}
                  className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                    filter === id
                      ? "bg-chip-active text-chip-active-fg"
                      : "bg-chip text-muted hover:text-fg"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setRulesOpen((v) => !v)}
              className="rounded-full border border-brand/45 bg-brand/12 px-3.5 py-1.5 text-[11px] font-semibold text-brand hover:bg-brand/20"
            >
              {rulesOpen ? "Ẩn quy tắc đề xuất" : "Quy tắc đề xuất theo thiết bị & gu"}
            </button>
          </div>

          {rulesOpen && rules && (
            <PersonaRulesPanel
              rules={rules}
              canEdit={canEditUsers}
              busy={rulesBusy}
              onChange={setRules}
              onSave={async (nextRules?: PersonaRules) => {
                if (!canEditUsers || rulesBusy) return;
                const payload = nextRules ?? rules;
                setRulesBusy(true);
                try {
                  const saved = await savePersonaRules(payload);
                  setRules(saved);
                  onNotify("ok", "Đã lưu quy tắc đề xuất theo thiết bị & gu xem.");
                  onRefresh();
                } catch (err) {
                  onNotify("err", err instanceof Error ? err.message : "Không lưu được quy tắc.");
                } finally {
                  setRulesBusy(false);
                }
              }}
            />
          )}

          {error ? (
            <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
              {error}
            </p>
          ) : !users ? (
            <div className="skeleton h-64 rounded-2xl" />
          ) : users.length === 0 ? (
            <div className="rounded-2xl border border-border bg-surface/60 p-8 text-center text-xs text-muted">
              Không tìm thấy người dùng nào khớp điều kiện lọc.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-border bg-surface/80">
              <table className="w-full min-w-[920px] text-left text-xs">
                <thead className="border-b border-border bg-canvas/60 text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-3">ShortID</th>
                    <th className="px-4 py-3">Người dùng & Email</th>
                    <th className="px-4 py-3">Đăng nhập / MK</th>
                    <th className="px-4 py-3">IP / Thiết bị</th>
                    <th className="px-4 py-3">Trạng thái & Đang xem</th>
                    <th className="px-4 py-3">Hạng / Trạng thái</th>
                    {(canEditUsers || canDeleteUsers) && <th className="px-4 py-3 text-right">Thao tác</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {users.map((item) => {
                    const isOnline = Boolean(item.onlineSinceAt);
                    const rowBusy = rowBusyId === item.shortId;
                    return (
                      <tr
                        key={item.shortId}
                        onClick={() => setSelectedShortId(item.shortId)}
                        className="cursor-pointer transition hover:bg-surface-hover/70"
                      >
                        <td className="px-4 py-3 font-mono font-bold text-brand">{item.shortId}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-semibold text-fg">{item.name}</span>
                            {item.verified && (
                              <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400">
                                ✓
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-muted">{item.email || "—"}</p>
                        </td>
                        <td className="px-4 py-3 text-muted">
                          <span className="rounded-full bg-chip px-2 py-0.5 text-[10px] font-semibold text-fg">
                            {item.authProvider === "google" ? "Google" : "Email"}
                          </span>
                          <p className="mt-1 text-[10px]">
                            {item.hasPassword ? "MK: Đã băm PBKDF2" : "Chưa đặt MK"}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-muted">
                          <p className="font-mono text-[11px] text-fg">{item.currentIp || "—"}</p>
                          <p className="text-[10px]">
                            {item.currentGeo || "—"} · {item.currentDevice || "—"}
                          </p>
                          {item.pendingIpAlert && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="mt-1 inline-flex items-center gap-1.5 rounded-md border border-amber-500/45 bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300"
                            >
                              <span>
                                Đổi IP: {item.pendingIpAlert.previousIp} → {item.pendingIpAlert.currentIp}
                              </span>
                              {canEditUsers && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={async () => {
                                    setRowBusyId(item.shortId);
                                    try {
                                      await ackAdminUserIpAlert(item.shortId);
                                      onNotify("ok", `Đã xác nhận cảnh báo đổi IP cho ${item.shortId}.`);
                                      onRefresh();
                                    } catch (err) {
                                      onNotify("err", err instanceof AdminApiError ? err.message : "Không xác nhận được.");
                                    } finally {
                                      setRowBusyId(null);
                                    }
                                  }}
                                  className="rounded bg-amber-400/20 px-1 font-bold text-amber-200 hover:bg-amber-400/35"
                                >
                                  Đã xem
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {isOnline ? (
                            <div className="space-y-1">
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                                <span className="size-1.5 animate-pulse rounded-full bg-emerald-400" />
                                Online · {formatElapsedDuration(item.onlineSinceAt, nowMs) || "vừa vào"}
                              </span>
                              {item.watchingNow?.title ? (
                                <p className="max-w-[230px] truncate text-[11px] font-medium text-brand" title={`${item.watchingNow.title}${item.watchingNow.episode ? ` - ${item.watchingNow.episode}` : ""}`}>
                                  {item.watchingNow.kind === "tv" ? "TV: " : item.watchingNow.kind === "room" ? "Xem chung: " : "Đang xem: "}
                                  {item.watchingNow.title}
                                  {item.watchingNow.episode ? ` · ${item.watchingNow.episode}` : ""}
                                </p>
                              ) : (
                                <p className="text-[10px] text-muted">Đang lướt web</p>
                              )}
                            </div>
                          ) : item.lastSeenAt ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-chip px-2 py-0.5 text-[10px] font-semibold text-muted">
                                <span className="size-1.5 rounded-full bg-muted" />
                                Offline · {formatElapsedDuration(item.lastSeenAt, nowMs)} trước
                              </span>
                              {item.personalityLabel && (
                                <p className="max-w-[200px] truncate text-[10px] text-muted/80">
                                  {item.personalityLabel}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-muted">Chưa từng online</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                item.vipActive
                                  ? "border border-red-400/50 bg-red-600/90 text-white"
                                  : item.tier === "vip"
                                    ? "bg-chip text-muted"
                                    : "bg-chip text-fg/80"
                              }`}
                            >
                              {item.vipActive ? "SUPERVIP" : item.tier === "vip" ? "VIP (Hết hạn)" : "FREE"}
                            </span>
                            {item.communityRole === "mod" && (
                              <span className="rounded-full border border-purple-400/50 bg-purple-600/90 px-2 py-0.5 text-[10px] font-bold text-white">
                                MOD
                              </span>
                            )}
                            {(item.gifAllowed || item.communityRole === "mod") && (
                              <span className="rounded-full border border-sky-400/50 bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                                GIF
                              </span>
                            )}
                            <BanBadge status={item.banStatus} />
                          </div>
                        </td>
                        {(canEditUsers || canDeleteUsers) && (
                          <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {canEditUsers && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={() => {
                                    setResetTarget(item);
                                    setResetPwdInput("");
                                  }}
                                  className="rounded-full border border-border bg-chip px-2.5 py-1 text-[10px] font-semibold text-fg transition hover:border-brand/50 hover:text-brand disabled:opacity-45"
                                >
                                  Đổi MK
                                </button>
                              )}
                              {canDeleteUsers && (
                                <button
                                  type="button"
                                  disabled={rowBusy}
                                  onClick={async () => {
                                    if (
                                      typeof window !== "undefined" &&
                                      !window.confirm(`Xoá vĩnh viễn tài khoản ${item.shortId} (${item.email || item.name})?`)
                                    ) {
                                      return;
                                    }
                                    setRowBusyId(item.shortId);
                                    try {
                                      await deleteAdminUser(item.shortId);
                                      if (selectedShortId === item.shortId) setSelectedShortId(null);
                                      onNotify("ok", `Đã xoá tài khoản ${item.shortId}.`);
                                      onRefresh();
                                    } catch (err) {
                                      onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được tài khoản.");
                                    } finally {
                                      setRowBusyId(null);
                                    }
                                  }}
                                  className="rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[10px] font-semibold text-red-400 transition hover:bg-red-500/20 disabled:opacity-45"
                                >
                                  {rowBusy ? "..." : "Xoá"}
                                </button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {resetTarget && (
            <div
              role="dialog"
              aria-modal="true"
              className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"
            >
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const nextPwd = resetPwdInput.trim();
                  if (nextPwd.length < 6) {
                    onNotify("err", "Mật khẩu mới tối thiểu 6 ký tự.");
                    return;
                  }
                  setRowBusyId(resetTarget.shortId);
                  try {
                    await resetAdminUserPassword(resetTarget.shortId, nextPwd);
                    onNotify("ok", `Đã đổi mật khẩu và đăng xuất mọi phiên của ${resetTarget.shortId}.`);
                    setResetTarget(null);
                    setResetPwdInput("");
                    onRefresh();
                  } catch (err) {
                    onNotify("err", err instanceof AdminApiError ? err.message : "Không đổi được mật khẩu.");
                  } finally {
                    setRowBusyId(null);
                  }
                }}
                className="w-full max-w-sm space-y-3 rounded-2xl border border-border bg-surface p-5 shadow-2xl"
              >
                <h3 className="text-sm font-bold text-fg">
                  Đổi mật khẩu cho {resetTarget.shortId} ({resetTarget.name})
                </h3>
                <p className="text-xs text-muted">
                  Tài khoản sẽ bị thu hồi các phiên đăng nhập cũ ngay sau khi đặt mật khẩu mới.
                </p>
                <input
                  type="password"
                  minLength={6}
                  autoFocus
                  value={resetPwdInput}
                  onChange={(e) => setResetPwdInput(e.target.value)}
                  placeholder="Nhập mật khẩu mới (>= 6 ký tự)"
                  className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-fg outline-none focus:border-brand"
                />
                <div className="flex justify-end gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    disabled={rowBusyId === resetTarget.shortId}
                    onClick={() => setResetTarget(null)}
                    className="rounded-full border border-border bg-chip px-4 py-1.5 font-semibold text-fg"
                  >
                    Huỷ
                  </button>
                  <button
                    type="submit"
                    disabled={rowBusyId === resetTarget.shortId || resetPwdInput.trim().length < 6}
                    className="rounded-full bg-brand px-4 py-1.5 font-bold text-brand-fg disabled:opacity-45"
                  >
                    {rowBusyId === resetTarget.shortId ? "Đang lưu..." : "Lưu mật khẩu"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-muted">
              <span>
                Trang {meta.page} / {meta.totalPages} · Tổng {meta.totalItems} tài khoản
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
      )}

      {subTab === "monetization" && (
        <MonetizationWorkspaceTab user={user} round={round} onNotify={onNotify} onRefresh={onRefresh} />
      )}

      {subTab === "ip-bans" && (
        <IpBanPanel user={user} round={round} onNotify={onNotify} onRefresh={onRefresh} />
      )}

      {subTab === "support" && (
        <SupportInboxPanel
          user={user}
          round={round}
          onNotify={onNotify}
          onRefresh={onRefresh}
          onOpenUserDrawer={(id) => setSelectedShortId(id)}
        />
      )}

      {subTab === "warnings" && (
        <WarningsManagementPanel
          user={user}
          round={round}
          onNotify={onNotify}
          onRefresh={onRefresh}
          onOpenUserDrawer={(id) => setSelectedShortId(id)}
        />
      )}

      <UserDetailDrawer
        key={selectedShortId ?? "none"}
        shortId={selectedShortId}
        user={user}
        onClose={() => setSelectedShortId(null)}
        onNotify={onNotify}
        onUpdated={onRefresh}
      />
    </div>
  );
}

function PersonaRulesPanel({
  rules,
  canEdit,
  busy,
  onChange,
  onSave,
}: {
  rules: PersonaRules;
  canEdit: boolean;
  busy: boolean;
  onChange: (next: PersonaRules) => void;
  onSave: (nextRules?: PersonaRules) => Promise<void>;
}) {
  const split = (s: string) =>
    s
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);

  const [mobileDraft, setMobileDraft] = useState(() => rules.mobileDefaultGenres.join(", "));
  const [desktopDraft, setDesktopDraft] = useState(() => rules.desktopDefaultGenres.join(", "));
  const [nightDraft, setNightDraft] = useState(() => rules.nightDefaultGenres.join(", "));

  const flushRules = useCallback((): PersonaRules => {
    const next: PersonaRules = {
      ...rules,
      mobileDefaultGenres: split(mobileDraft),
      desktopDefaultGenres: split(desktopDraft),
      nightDefaultGenres: split(nightDraft),
    };
    onChange(next);
    return next;
  }, [desktopDraft, mobileDraft, nightDraft, onChange, rules]);

  return (
    <div className="grid gap-3 rounded-2xl border border-brand/35 bg-surface/85 p-4 text-xs sm:grid-cols-2">
      <div className="flex items-center justify-between gap-2 sm:col-span-2">
        <label className="flex items-center gap-2 font-semibold text-fg">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={rules.autoInferFromHistory}
            onChange={(e) => onChange({ ...rules, autoInferFromHistory: e.target.checked })}
          />
          Tự suy luận thể loại từ lịch sử xem, tìm kiếm &amp; phim yêu thích
        </label>
        {canEdit && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void onSave(flushRules())}
            className="rounded-full bg-brand px-4 py-1.5 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
          >
            {busy ? "Đang lưu…" : "Lưu quy tắc"}
          </button>
        )}
      </div>

      <label className="block">
        <span className="text-muted">Mặc định Điện thoại (iOS/Android)</span>
        <input
          disabled={!canEdit}
          value={mobileDraft}
          onChange={(e) => setMobileDraft(e.target.value)}
          onBlur={() => onChange({ ...rules, mobileDefaultGenres: split(mobileDraft) })}
          placeholder="vd: hanh-dong, hoat-hinh"
          className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
        />
      </label>

      <label className="block">
        <span className="text-muted">Mặc định Máy tính (Desktop)</span>
        <input
          disabled={!canEdit}
          value={desktopDraft}
          onChange={(e) => setDesktopDraft(e.target.value)}
          onBlur={() => onChange({ ...rules, desktopDefaultGenres: split(desktopDraft) })}
          placeholder="vd: phim-bo, tinh-cam"
          className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
        />
      </label>

      <label className="block">
        <span className="text-muted">Mặc định Cày đêm (21h–5h)</span>
        <input
          disabled={!canEdit}
          value={nightDraft}
          onChange={(e) => setNightDraft(e.target.value)}
          onBlur={() => onChange({ ...rules, nightDefaultGenres: split(nightDraft) })}
          placeholder="vd: kinh-di, hanh-dong"
          className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
        />
      </label>

      <label className="block">
        <span className="text-muted">Ghi chú phụ đề xuất trên trang chủ</span>
        <input
          disabled={!canEdit}
          value={rules.customBannerNote}
          onChange={(e) => onChange({ ...rules, customBannerNote: e.target.value })}
          maxLength={160}
          placeholder="Tuỳ chọn ghi chú hiển thị cho người xem"
          className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
        />
      </label>
    </div>
  );
}

function BanBadge({ status }: { status: AdminUserSummary["banStatus"] }) {
  if (status === "permanent") {
    return (
      <span className="rounded-full bg-red-500/20 px-2.5 py-0.5 text-[10px] font-bold text-red-300">
        Khoá vĩnh viễn
      </span>
    );
  }
  if (status === "temporary") {
    return (
      <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
        Tạm khoá
      </span>
    );
  }
  if (status === "shadowban") {
    return (
      <span className="rounded-full bg-purple-500/20 px-2.5 py-0.5 text-[10px] font-bold text-purple-300">
        Shadowban
      </span>
    );
  }
  return (
    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-400">
      Hoạt động
    </span>
  );
}
