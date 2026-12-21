/* Lucian UX/UI Prompt #184 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#184 */
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import {
  deleteStaffAccount,
  getRbacSnapshot,
  saveRolePermissions,
  saveStaffAccount,
} from "../shared/admin-api";
import {
  hasAdminPerm,
  roleDisplayLabel,
  type AdminAuthUser,
  type PermissionMatrix,
  type RbacPayload,
  type StaffAccountView,
} from "../shared/admin-types";
import { LockIcon } from "../shared/AdminIcons";
import { StaffModal } from "./StaffModal";

const MODULE_LABELS: Record<string, string> = {
  overview: "Tổng quan & Hệ thống",
  studio: "Hero & Bố cục",
  ads: "Quảng cáo đè & Banner",
  movies: "Kho phim & Nội dung",
  streaming: "Máy chủ & Lọc HLS",
  rooms: "Xem Chung, Diễn đàn & Cộng đồng",
  users: "Người dùng, VIP & Hỗ trợ",
  adult: "Phim 18+ (Kiểm duyệt, Uploader & Thù lao)",
  system: "RBAC, Bảo mật & Cài đặt",
};

const ROLE_DESCRIPTIONS: Record<string, string> = {
  super_admin: "Super Admin: Toàn quyền cấu hình hệ thống, bảo mật, nhân sự RBAC và dữ liệu.",
  content_admin:
    "Quản trị Nội dung: Quản lý phim, studio, quảng cáo, cộng đồng và tài khoản người xem.",
  ad_manager: "Quản lý Quảng cáo: Tập trung quản lý vị trí quảng cáo, banner và số liệu hiển thị.",
  moderator:
    "Điều phối viên (Moderator): Quản lý diễn đàn, phòng chat cộng đồng, thông báo tổng, kiểm duyệt bình luận & phòng Xem chung, xử lý báo lỗi và hỗ trợ người dùng.",
  uploader: "Biên tập / Uploader: Quản lý kho phim CMS, ghi đè phim và nguồn phát.",
  compliance:
    "Kiểm duyệt Tuân thủ (18+): Thẩm định hồ sơ xác minh danh tính Uploader, kiểm duyệt video 18+, xử lý báo cáo vi phạm và từ khoá cấm.",
  finance:
    "Kế toán / Thù lao (18+): Xem thống kê lượt xem 18+, tính thù lao uploader và đối soát chi trả.",
};

const MODERATOR_DEFAULT_MATRIX: PermissionMatrix = {
  overview: { view: true, create: false, edit: false, delete: false },
  studio: { view: false, create: false, edit: false, delete: false },
  ads: { view: false, create: false, edit: false, delete: false },
  movies: { view: true, create: false, edit: false, delete: false },
  streaming: { view: false, create: false, edit: false, delete: false },
  rooms: { view: true, create: true, edit: true, delete: true },
  users: { view: true, create: true, edit: true, delete: true },
  adult: { view: true, create: false, edit: true, delete: false },
  system: { view: false, create: false, edit: false, delete: false },
};

const ACTION_LABELS: Record<string, string> = {
  view: "Xem",
  create: "Thêm",
  edit: "Sửa",
  delete: "Xoá",
};

interface RbacMatrixPanelProps {
  user: AdminAuthUser;
  round: number;
  initialSnapshot?: RbacPayload | null;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
  onSnapshotLoaded?: (snapshot: RbacPayload) => void;
}

export function RbacMatrixPanel({
  user,
  round,
  initialSnapshot,
  onNotify,
  onRefresh,
  onSnapshotLoaded,
}: RbacMatrixPanelProps) {
  const [snapshot, setSnapshot] = useState<RbacPayload | null>(() => initialSnapshot ?? null);
  const seededRoundRef = useRef<number | null>(initialSnapshot ? round : null);
  const [selectedRole, setSelectedRole] = useState("content_admin");
  const [draftMatrix, setDraftMatrix] = useState<PermissionMatrix>({});
  const [savingRole, setSavingRole] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffAccountView | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canViewSystem = hasAdminPerm(user, "system", "view");
  const canCreateStaff = hasAdminPerm(user, "system", "create");
  const canEditSystem = hasAdminPerm(user, "system", "edit");
  const canDeleteStaff = hasAdminPerm(user, "system", "delete");

  useEffect(() => {
    if (!canViewSystem) return;
    if (seededRoundRef.current === round && initialSnapshot) {
      seededRoundRef.current = null;
      return;
    }
    let cancelled = false;

    async function load() {
      try {
        const data = await getRbacSnapshot();
        if (cancelled) return;
        setSnapshot(data);
        setError(null);
        onSnapshotLoaded?.(data);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được ma trận RBAC.");
        }
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [canViewSystem, initialSnapshot, onSnapshotLoaded, round]);

  const activeRole = useMemo(() => {
    if (!snapshot) return selectedRole;
    return snapshot.roles.includes(selectedRole) ? selectedRole : snapshot.roles[0] ?? "super_admin";
  }, [selectedRole, snapshot]);

  const currentMatrix: PermissionMatrix = useMemo(() => {
    if (draftMatrix && Object.keys(draftMatrix).length > 0) return draftMatrix;
    return snapshot?.rolePermissions?.[activeRole] ?? {};
  }, [activeRole, draftMatrix, snapshot]);

  const handleSelectRole = useCallback(
    (role: string) => {
      setSelectedRole(role);
      setDraftMatrix(snapshot?.rolePermissions?.[role] ?? {});
    },
    [snapshot],
  );

  const togglePermission = useCallback(
    (moduleId: string, action: string) => {
      if (!canEditSystem) return;
      if (activeRole === "super_admin" && (moduleId === "users" || moduleId === "system")) {
        return;
      }
      setDraftMatrix((prev) => {
        const base = Object.keys(prev).length > 0 ? prev : snapshot?.rolePermissions?.[activeRole] ?? {};
        const modRow = base[moduleId] ?? {};
        return {
          ...base,
          [moduleId]: {
            ...modRow,
            [action]: !modRow[action],
          },
        };
      });
    },
    [activeRole, canEditSystem, snapshot],
  );

  const handleSaveMatrix = useCallback(async () => {
    if (!canEditSystem) return;
    setSavingRole(true);
    try {
      const saved = await saveRolePermissions(activeRole, currentMatrix);
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              rolePermissions: { ...prev.rolePermissions, [activeRole]: saved },
            }
          : prev,
      );
      setDraftMatrix(saved);
      onNotify("ok", `Đã lưu ma trận quyền cho vai trò ${roleDisplayLabel(activeRole)}.`);
      onRefresh();
    } catch (err) {
      onNotify("err", err instanceof Error ? err.message : "Không lưu được ma trận phân quyền.");
    } finally {
      setSavingRole(false);
    }
  }, [activeRole, canEditSystem, currentMatrix, onNotify, onRefresh]);

  const handleToggleStaff = useCallback(
    async (staff: StaffAccountView) => {
      try {
        await saveStaffAccount({
          id: staff.id,
          username: staff.username,
          displayName: staff.displayName,
          role: staff.role,
          enabled: !staff.enabled,
        });
        onNotify(
          "ok",
          `${staff.enabled ? "Đã tạm khoá" : "Đã mở lại"} nhân sự ${staff.username}.`,
        );
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof Error ? err.message : "Không đổi được trạng thái nhân sự.");
      }
    },
    [onNotify, onRefresh],
  );

  const handleDeleteStaff = useCallback(
    async (staff: StaffAccountView) => {
      try {
        await deleteStaffAccount(staff.id);
        onNotify("ok", `Đã xoá nhân sự ${staff.username}.`);
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof Error ? err.message : "Không xoá được nhân sự.");
      }
    },
    [onNotify, onRefresh],
  );

  if (!canViewSystem) {
    return (
      <div className="rounded-2xl border border-border bg-surface/75 p-5 text-xs text-muted">
        Tài khoản hiện tại không có quyền xem cấu hình phân quyền RBAC (`system:view`).
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
        {error}
      </div>
    );
  }

  if (!snapshot) {
    return <div className="skeleton h-64 rounded-2xl" />;
  }

  return (
    <div className="grid gap-6 xl:grid-cols-[1.25fr_1fr]">
      <section className="rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-brand">
              Lucian #184 · Ma trận RBAC 5 × 8 × 4
            </p>
            <h3 className="mt-1 text-base font-bold text-fg">
              Phân quyền chi tiết theo Vai trò & Phân hệ
            </h3>
            <p className="mt-0.5 text-xs text-muted">
              Bấm vào ô tròn để bật/tắt quyền Xem, Thêm, Sửa, Xoá. Quyền cốt lõi của Super Admin được khoá cứng.
            </p>
          </div>
          {canEditSystem && (
            <button
              type="button"
              disabled={savingRole}
              onClick={() => void handleSaveMatrix()}
              className="rounded-full bg-brand px-4 py-2 text-xs font-bold text-brand-fg transition hover:brightness-110 disabled:opacity-45"
            >
              {savingRole ? "Đang lưu…" : "Lưu ma trận vai trò"}
            </button>
          )}
        </div>

        <div className="no-scrollbar mt-4 flex flex-wrap gap-1.5 pb-1">
          {snapshot.roles.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => handleSelectRole(r)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                activeRole === r
                  ? "bg-brand text-brand-fg shadow-sm"
                  : "border border-border bg-canvas/70 text-muted hover:border-brand/40 hover:text-fg"
              }`}
            >
              {roleDisplayLabel(r)}
            </button>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-canvas/55 px-3.5 py-2.5 text-xs">
          <p className="min-w-0 flex-1 text-muted">
            {ROLE_DESCRIPTIONS[activeRole] ?? `Vai trò ${roleDisplayLabel(activeRole)}`}
          </p>
          {activeRole === "moderator" && canEditSystem && (
            <button
              type="button"
              onClick={() => setDraftMatrix(MODERATOR_DEFAULT_MATRIX)}
              className="shrink-0 rounded-full border border-purple-400/45 bg-purple-500/15 px-3 py-1 text-[11px] font-semibold text-purple-200 hover:bg-purple-500/25"
            >
              Áp dụng quyền chuẩn Điều phối viên
            </button>
          )}
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="u184-matrix">
            <thead>
              <tr>
                <th>Phân hệ (Module)</th>
                {snapshot.actions.map((action) => (
                  <th key={action}>{ACTION_LABELS[action] ?? action}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {snapshot.modules.map((mod) => {
                const modPerms = currentMatrix[mod] ?? {};
                const locked =
                  activeRole === "super_admin" && (mod === "users" || mod === "system");
                return (
                  <tr key={mod}>
                    <td>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-fg">
                          {MODULE_LABELS[mod] ?? mod}
                        </span>
                        {locked && <LockIcon width={12} height={12} className="text-brand" />}
                      </div>
                      <span className="text-[11px] text-muted">{mod}</span>
                    </td>
                    {snapshot.actions.map((action) => {
                      const allowed = locked ? true : Boolean(modPerms[action]);
                      return (
                        <td key={action}>
                          <button
                            type="button"
                            disabled={!canEditSystem || locked}
                            aria-pressed={allowed}
                            aria-label={`${roleDisplayLabel(activeRole)} ${mod} ${action}`}
                            title={
                              locked
                                ? "Quyền cốt lõi của Super Admin được khoá bảo vệ"
                                : `${allowed ? "Đang bật" : "Đang tắt"} — bấm để đổi`
                            }
                            onClick={() => togglePermission(mod, action)}
                            className="u184-cell motion-btn"
                          >
                            {allowed ? "✓" : "−"}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-fg">Tài khoản nhân sự</h3>
            <p className="mt-0.5 text-xs text-muted">
              {snapshot.staff.length} nhân sự đang cấu hình trong hệ thống.
            </p>
          </div>
          {canCreateStaff && (
            <button
              type="button"
              onClick={() => {
                setEditingStaff(null);
                setModalOpen(true);
              }}
              className="rounded-full bg-brand px-3.5 py-2 text-xs font-bold text-brand-fg transition hover:brightness-110"
            >
              + Thêm nhân sự
            </button>
          )}
        </div>

        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-canvas/60">
          {snapshot.staff.length === 0 ? (
            <p className="p-4 text-xs text-muted">
              Chưa có tài khoản nhân sự riêng (đang dùng RAPPHIM_ADMIN_TOKEN).
            </p>
          ) : (
            snapshot.staff.map((staff) => (
              <div key={staff.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-semibold text-fg">{staff.displayName}</p>
                    <span className="rounded bg-chip px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                      @{staff.username}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    <span className="font-semibold text-brand">{roleDisplayLabel(staff.role)}</span>
                    {" · "}
                    <span suppressHydrationWarning>tạo {relativeTime(staff.createdAt) ?? "gần đây"}</span>
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  {canEditSystem && (
                    <button
                      type="button"
                      onClick={() => void handleToggleStaff(staff)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                        staff.enabled
                          ? "bg-emerald-500/15 text-emerald-400"
                          : "bg-chip text-muted"
                      }`}
                    >
                      {staff.enabled ? "Hoạt động" : "Đang khoá"}
                    </button>
                  )}
                  {canEditSystem && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingStaff(staff);
                        setModalOpen(true);
                      }}
                      className="rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-fg hover:border-brand/40"
                    >
                      Sửa
                    </button>
                  )}
                  {canDeleteStaff && (
                    <button
                      type="button"
                      aria-label={`Xoá nhân sự ${staff.username}`}
                      onClick={() => void handleDeleteStaff(staff)}
                      className="grid size-7 place-items-center rounded-full text-muted hover:bg-surface-hover hover:text-red-400"
                    >
                      <TrashIcon width={14} height={14} />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <StaffModal
        open={modalOpen}
        editing={editingStaff}
        roles={snapshot.roles}
        onClose={() => setModalOpen(false)}
        onSaved={() => onRefresh()}
        onNotify={onNotify}
      />
    </div>
  );
}
