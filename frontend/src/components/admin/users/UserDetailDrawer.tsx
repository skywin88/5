"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

import { CloseIcon } from "@/components/ui/icons";

import { AdminApiError, getAdminUserDetail, patchAdminUser } from "../shared/admin-api";
import {
  hasAdminPerm,
  type AdminAuthUser,
  type AdminUserDetail,
  type BanStatus,
  type CommunityRole,
  type UserTier,
} from "../shared/admin-types";
import { UserActivityTab } from "./UserActivityTab";
import { UserCommsTab } from "./UserCommsTab";
import { UserSecurityTab } from "./UserSecurityTab";

type DrawerTab = "profile" | "security" | "activity" | "comms";

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

interface UserDetailDrawerProps {
  shortId: string | null;
  user: AdminAuthUser;
  onClose: () => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onUpdated: () => void;
}

export function UserDetailDrawer({
  shortId,
  user,
  onClose,
  onNotify,
  onUpdated,
}: UserDetailDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>("profile");
  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [verified, setVerified] = useState(false);
  const [tier, setTier] = useState<UserTier>("free");
  const [vipExpiryInput, setVipExpiryInput] = useState("");
  const [clearVipExpiry, setClearVipExpiry] = useState(false);
  const [vipDaysInput, setVipDaysInput] = useState(30);
  const [communityRole, setCommunityRole] = useState<CommunityRole>("none");
  const [gifAllowed, setGifAllowed] = useState(false);
  const [banStatus, setBanStatus] = useState<BanStatus>("none");
  const [banReason, setBanReason] = useState("");
  const [banExpiryInput, setBanExpiryInput] = useState("");
  const [note, setNote] = useState("");
  const [preferredGenresInput, setPreferredGenresInput] = useState("");
  const [personalityLabel, setPersonalityLabel] = useState("");
  const [saving, setSaving] = useState(false);

  const canEdit = hasAdminPerm(user, "users", "edit");
  const canCreate = hasAdminPerm(user, "users", "create");
  const canDelete = hasAdminPerm(user, "users", "delete") || canEdit;

  const applyDetailToForm = useCallback((d: AdminUserDetail) => {
    setDetail(d);
    setName(d.user.name);
    setVerified(d.user.verified);
    setTier(d.user.tier);
    setVipExpiryInput(toLocalInput(d.user.vipExpiresAt));
    setClearVipExpiry(false);
    setCommunityRole(d.user.communityRole === "mod" ? "mod" : "none");
    setGifAllowed(Boolean(d.user.gifAllowed));
    setBanStatus(d.user.banStatus);
    setBanReason(d.user.banReason || "");
    setBanExpiryInput(toLocalInput(d.user.banExpiresAt));
    setNote(d.user.note || "");
    setPreferredGenresInput((d.user.preferredGenres ?? []).join(", "));
    setPersonalityLabel(d.user.personalityLabel || "");
  }, []);

  const loadDetail = useCallback(async () => {
    if (!shortId) return;
    try {
      const data = await getAdminUserDetail(shortId);
      applyDetailToForm(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được chi tiết người dùng.");
    }
  }, [applyDetailToForm, shortId]);

  useEffect(() => {
    if (!shortId) return;
    let cancelled = false;

    async function runLoad() {
      if (!shortId) return;
      try {
        const data = await getAdminUserDetail(shortId);
        if (cancelled) return;
        applyDetailToForm(data);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được chi tiết người dùng.");
        }
      }
    }

    runLoad();
    return () => {
      cancelled = true;
    };
  }, [applyDetailToForm, shortId]);

  useEffect(() => {
    if (!shortId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortId, onClose]);

  if (!shortId || typeof document === "undefined") return null;

  async function handleSaveProfile(event: FormEvent) {
    event.preventDefault();
    if (!shortId || !canEdit || saving) return;
    setSaving(true);
    try {
      const parsedGenres = preferredGenresInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await patchAdminUser(shortId, {
        name: name.trim(),
        verified,
        tier,
        vipExpiresAt: clearVipExpiry
          ? null
          : vipExpiryInput
            ? new Date(vipExpiryInput).toISOString()
            : null,
        clearVipExpiry,
        communityRole,
        gifAllowed,
        banStatus,
        banReason: banStatus === "none" ? "" : banReason.trim(),
        banExpiresAt:
          banStatus === "temporary" && banExpiryInput
            ? new Date(banExpiryInput).toISOString()
            : null,
        note: note.trim(),
        preferredGenres: parsedGenres,
        personalityLabel: personalityLabel.trim(),
      });
      await loadDetail();
      onNotify("ok", `Đã lưu hồ sơ ${shortId}.`);
      onUpdated();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không cập nhật được hồ sơ.");
    } finally {
      setSaving(false);
    }
  }

  async function handleQuickVipDays(days: number) {
    if (!shortId || !canEdit || saving) return;
    setSaving(true);
    try {
      await patchAdminUser(shortId, {
        tier: days <= 0 ? "free" : "vip",
        days,
        ...(days <= 0 ? { clearVipExpiry: true } : {}),
      });
      await loadDetail();
      onNotify(
        "ok",
        days <= 0
          ? `Đã thu hồi quyền SuperVIP của ${shortId}.`
          : `Đã cấp/gia hạn SuperVIP +${days} ngày cho ${shortId}.`,
      );
      onUpdated();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không cập nhật được SuperVIP.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleModRole() {
    if (!shortId || !canEdit || saving) return;
    const nextRole: CommunityRole = detail?.user.communityRole === "mod" ? "none" : "mod";
    setSaving(true);
    try {
      await patchAdminUser(shortId, { communityRole: nextRole });
      await loadDetail();
      onNotify(
        "ok",
        nextRole === "mod"
          ? `Đã chỉ định ${shortId} làm Điều phối viên (Mod).`
          : `Đã gỡ quyền Mod của ${shortId}.`,
      );
      onUpdated();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không cập nhật được quyền Mod.");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleGifAllowed() {
    if (!shortId || !canEdit || saving) return;
    const nextGif = !detail?.user.gifAllowed;
    setSaving(true);
    try {
      await patchAdminUser(shortId, { gifAllowed: nextGif });
      await loadDetail();
      onNotify(
        "ok",
        nextGif
          ? `Đã cấp quyền avatar/hình nền GIF động cho ${shortId}.`
          : `Đã tắt quyền GIF động của ${shortId}.`,
      );
      onUpdated();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không cập nhật được quyền GIF.");
    } finally {
      setSaving(false);
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[120] flex justify-end">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
        aria-hidden="true"
      />
      <aside className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-border bg-surface shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-brand/20 px-2 py-0.5 font-mono text-xs font-bold text-brand">
                {shortId}
              </span>
              {detail?.user.verified && (
                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                  Đã xác minh
                </span>
              )}
              {detail?.user.vipActive && (
                <span className="rounded-full border border-red-400/50 bg-red-600/90 px-2 py-0.5 text-[10px] font-bold text-white">
                  SUPERVIP
                </span>
              )}
              {detail?.user.communityRole === "mod" && (
                <span className="rounded-full border border-purple-400/50 bg-purple-600/90 px-2 py-0.5 text-[10px] font-bold text-white">
                  MOD
                </span>
              )}
              {(detail?.user.gifAllowed || detail?.user.communityRole === "mod") && (
                <span className="rounded-full border border-sky-400/50 bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                  GIF ĐỘNG
                </span>
              )}
            </div>
            <h3 className="mt-1 truncate text-base font-bold text-fg">
              {detail?.user.name || "Đang tải hồ sơ..."}
            </h3>
            <p className="truncate text-xs text-muted">{detail?.user.email || "—"}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hồ sơ"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-chip text-fg hover:bg-chip-hover"
          >
            <CloseIcon width={16} height={16} />
          </button>
        </header>

        <nav className="no-scrollbar flex gap-1.5 overflow-x-auto border-b border-border bg-canvas/40 px-5 py-2.5">
          {(
            [
              ["profile", "Hồ sơ & Điều chỉnh"],
              ["security", "Bảo mật & Thiết bị/IP"],
              ["activity", "Hành vi Xem & Tìm kiếm"],
              ["comms", "Nhắn tin & Cảnh báo"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                tab === id ? "bg-brand text-brand-fg" : "bg-chip text-muted hover:text-fg"
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="flex-1 overflow-y-auto p-5">
          {error ? (
            <p className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
              {error}
            </p>
          ) : !detail ? (
            <div className="skeleton h-56 rounded-2xl" />
          ) : (
            <>
              {tab === "profile" && (
                <div className="space-y-4">
                  {canEdit && (
                    <div className="grid gap-3 rounded-2xl border border-border bg-canvas/60 p-4 text-xs sm:grid-cols-2">
                      <div className="space-y-2">
                        <p className="font-bold text-fg">Thao tác nhanh SuperVIP</p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={3650}
                            value={vipDaysInput}
                            onChange={(e) => setVipDaysInput(Math.max(1, Number(e.target.value) || 1))}
                            aria-label="Số ngày cấp VIP"
                            className="w-20 rounded-xl border border-border bg-surface px-2.5 py-1.5 font-mono text-fg"
                          />
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleQuickVipDays(vipDaysInput)}
                            className="rounded-full bg-red-600 px-3 py-1.5 font-bold text-white hover:brightness-110 disabled:opacity-45"
                          >
                            + Cấp / Gia hạn VIP
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleQuickVipDays(0)}
                            className="rounded-full border border-red-500/45 bg-red-500/15 px-3 py-1.5 font-semibold text-red-300 hover:bg-red-500/25 disabled:opacity-45"
                          >
                            Thu hồi VIP ngay
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <p className="font-bold text-fg">Quyền Cộng đồng &amp; GIF động</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-muted">
                            Hiện tại:{" "}
                            <strong className="text-fg">
                              {detail.user.communityRole === "mod" ? "Mod (Điều phối)" : "Thành viên thường"}
                            </strong>
                          </span>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleToggleModRole()}
                            className={`rounded-full px-3.5 py-1.5 font-bold transition disabled:opacity-45 ${
                              detail.user.communityRole === "mod"
                                ? "border border-purple-400/50 bg-purple-500/15 text-purple-200 hover:bg-purple-500/25"
                                : "bg-purple-600 text-white hover:brightness-110"
                            }`}
                          >
                            {detail.user.communityRole === "mod" ? "Gỡ quyền Mod" : "Chỉ định làm Mod"}
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void handleToggleGifAllowed()}
                            className={`rounded-full px-3.5 py-1.5 font-bold transition disabled:opacity-45 ${
                              detail.user.gifAllowed
                                ? "border border-sky-400/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25"
                                : "border border-border bg-chip text-fg hover:border-sky-400/50"
                            }`}
                          >
                            {detail.user.gifAllowed ? "Tắt quyền GIF động" : "Chỉ định GIF động"}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  <form onSubmit={handleSaveProfile} className="grid gap-4 text-xs sm:grid-cols-2">
                  <label className="block">
                    <span className="font-medium text-muted">Tên hiển thị</span>
                    <input
                      value={name}
                      disabled={!canEdit}
                      onChange={(e) => setName(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                    />
                  </label>

                  <div className="flex items-end pb-2">
                    <label className="flex items-center gap-2 font-semibold text-fg">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={verified}
                        onChange={(e) => setVerified(e.target.checked)}
                      />
                      Tích xác minh tài khoản (Verified)
                    </label>
                  </div>

                  <label className="block">
                    <span className="font-medium text-muted">Hạng tài khoản (Tier)</span>
                    <select
                      value={tier}
                      disabled={!canEdit}
                      onChange={(e) => setTier(e.target.value as UserTier)}
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                    >
                      <option value="free">Free (Thường)</option>
                      <option value="vip">VIP (Miễn quảng cáo)</option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="font-medium text-muted">Hết hạn VIP (để trống = vĩnh viễn)</span>
                    <div className="mt-1 flex gap-1.5">
                      <input
                        type="datetime-local"
                        disabled={!canEdit || tier !== "vip"}
                        value={vipExpiryInput}
                        onChange={(e) => {
                          setVipExpiryInput(e.target.value);
                          setClearVipExpiry(false);
                        }}
                        className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg disabled:opacity-45"
                      />
                      {vipExpiryInput && canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            setVipExpiryInput("");
                            setClearVipExpiry(true);
                          }}
                          className="rounded-xl bg-chip px-2.5 text-[11px] font-semibold text-fg"
                        >
                          Xoá hạn
                        </button>
                      )}
                    </div>
                  </label>

                  <label className="block">
                    <span className="font-medium text-muted">Trạng thái khoá (BanStatus)</span>
                    <select
                      value={banStatus}
                      disabled={!canEdit}
                      onChange={(e) => setBanStatus(e.target.value as BanStatus)}
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                    >
                      <option value="none">Bình thường (none)</option>
                      <option value="temporary">Tạm khoá (temporary)</option>
                      <option value="permanent">Khoá vĩnh viễn (permanent)</option>
                      <option value="shadowban">Shadowban (ẩn tương tác)</option>
                    </select>
                  </label>

                  <label className="block">
                    <span className="font-medium text-muted">Hết hạn tạm khoá</span>
                    <input
                      type="datetime-local"
                      disabled={!canEdit || banStatus !== "temporary"}
                      value={banExpiryInput}
                      onChange={(e) => setBanExpiryInput(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-45"
                    />
                  </label>

                  <label className="block sm:col-span-2">
                    <span className="font-medium text-muted">Lý do khoá / cảnh báo hiển thị cho người dùng</span>
                    <input
                      value={banReason}
                      disabled={!canEdit || banStatus === "none"}
                      onChange={(e) => setBanReason(e.target.value)}
                      placeholder="Nhập lý do vi phạm..."
                      maxLength={240}
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-45"
                    />
                  </label>

                  <label className="block sm:col-span-2">
                    <span className="font-medium text-muted">
                      Thể loại đề xuất riêng (slug, phân cách dấu phẩy — bỏ trống để tự suy luận)
                    </span>
                    <input
                      value={preferredGenresInput}
                      disabled={!canEdit}
                      onChange={(e) => setPreferredGenresInput(e.target.value)}
                      placeholder="vd: hanh-dong, hoat-hinh, kinh-di"
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                    />
                    {detail.user.inferredGenres && detail.user.inferredGenres.length > 0 && (
                      <p className="mt-1 text-[11px] text-muted">
                        Tự suy luận từ lịch sử: <span className="text-fg">{detail.user.inferredGenres.join(", ")}</span>
                      </p>
                    )}
                  </label>

                  <label className="block sm:col-span-2">
                    <span className="font-medium text-muted">Nhãn tính cách / Gu xem (hiển thị Admin & trang chủ)</span>
                    <input
                      value={personalityLabel}
                      disabled={!canEdit}
                      onChange={(e) => setPersonalityLabel(e.target.value)}
                      maxLength={80}
                      placeholder="vd: Gu Hành động · Xem đêm trên di động"
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                    />
                  </label>

                  <div className="space-y-2 sm:col-span-2">
                    <label className="block">
                      <span className="font-medium text-muted">Vai trò cộng đồng (communityRole)</span>
                      <select
                        value={communityRole}
                        disabled={!canEdit}
                        onChange={(e) => setCommunityRole(e.target.value as CommunityRole)}
                        className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                      >
                        <option value="none">Thành viên thường (none)</option>
                        <option value="mod">Điều phối viên cộng đồng (mod)</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-2 pt-1 font-semibold text-fg">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={gifAllowed}
                        onChange={(e) => setGifAllowed(e.target.checked)}
                      />
                      Chỉ định quyền tải ảnh đại diện / hình nền GIF động
                    </label>
                  </div>

                  <label className="block sm:col-span-2">
                    <span className="font-medium text-muted">Ghi chú nội bộ (chỉ Admin xem)</span>
                    <textarea
                      rows={3}
                      value={note}
                      disabled={!canEdit}
                      onChange={(e) => setNote(e.target.value)}
                      maxLength={400}
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                    />
                  </label>

                  {canEdit && (
                    <div className="sm:col-span-2">
                      <button
                        type="submit"
                        disabled={saving}
                        className="rounded-full bg-brand px-5 py-2.5 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
                      >
                        {saving ? "Đang lưu…" : "Lưu thay đổi hồ sơ"}
                      </button>
                    </div>
                  )}
                </form>
                </div>
              )}

              {tab === "security" && (
                <UserSecurityTab
                  shortId={shortId}
                  userSummary={detail.user}
                  ipHistory={detail.ipHistory}
                  canEdit={canEdit}
                  canCreate={canCreate}
                  onReload={loadDetail}
                  onUpdated={onUpdated}
                  onDeleted={onClose}
                  onNotify={onNotify}
                />
              )}

              {tab === "activity" && (
                <UserActivityTab
                  library={detail.library}
                  interactionLogs={detail.interactionLogs}
                />
              )}

              {tab === "comms" && (
                <UserCommsTab
                  shortId={shortId}
                  canCreate={canCreate}
                  canDelete={canDelete}
                  warnings={detail.warnings}
                  tickets={detail.supportTickets}
                  onReload={loadDetail}
                  onNotify={onNotify}
                />
              )}
            </>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
