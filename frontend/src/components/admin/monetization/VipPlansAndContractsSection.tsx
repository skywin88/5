"use client";

import { useCallback, useState, type FormEvent } from "react";

import { TrashIcon } from "@/components/ui/icons";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { deleteVipPlan, saveVipPlan } from "../shared/ops-monetization-api";
import {
  formatVnd,
  type AdPartnerContract,
  type VipPlan,
  type VipPlanInput,
} from "../shared/ops-monetization-types";
import { PartnerContractsSection } from "./PartnerContractsSection";

interface VipPlansAndContractsSectionProps {
  user: AdminAuthUser;
  plans: VipPlan[];
  contracts: AdPartnerContract[];
  onNotify: (kind: "ok" | "err", text: string) => void;
  onMutated: () => void;
}

const EMPTY_PLAN = {
  id: "",
  code: "",
  name: "",
  priceVnd: 49000,
  durationDays: 30,
  badge: "",
  description: "",
  featuresText: "Không quảng cáo\nChất lượng 4K / 60fps\nHuy hiệu VIP",
  active: true,
  sortOrder: 1,
};

const INPUT_CLS =
  "mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-fg outline-none focus:border-brand/60";

export function VipPlansAndContractsSection({
  user,
  plans,
  contracts,
  onNotify,
  onMutated,
}: VipPlansAndContractsSectionProps) {
  const [planOpen, setPlanOpen] = useState(false);
  const [planForm, setPlanForm] = useState(EMPTY_PLAN);
  const [savingPlan, setSavingPlan] = useState(false);

  const canCreate = hasAdminPerm(user, "users", "create");
  const canEdit = hasAdminPerm(user, "users", "edit");
  const canDelete = hasAdminPerm(user, "users", "delete");

  const startEditPlan = useCallback((plan: VipPlan) => {
    setPlanForm({
      id: plan.id,
      code: plan.code,
      name: plan.name,
      priceVnd: plan.priceVnd,
      durationDays: plan.durationDays,
      badge: plan.badge ?? "",
      description: plan.description ?? "",
      featuresText: (plan.features ?? []).join("\n"),
      active: plan.active,
      sortOrder: plan.sortOrder ?? 1,
    });
    setPlanOpen(true);
  }, []);

  const handleSavePlan = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (savingPlan || (!canCreate && !canEdit)) return;
      const code = planForm.code.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
      if (!code || !planForm.name.trim()) {
        onNotify("err", "Vui lòng nhập mã gói và tên gói VIP hợp lệ.");
        return;
      }

      setSavingPlan(true);
      try {
        const payload: VipPlanInput = {
          ...(planForm.id ? { id: planForm.id } : {}),
          code,
          name: planForm.name.trim(),
          priceVnd: Math.max(0, Math.round(Number(planForm.priceVnd) || 0)),
          durationDays: Math.max(1, Math.round(Number(planForm.durationDays) || 30)),
          badge: planForm.badge.trim(),
          description: planForm.description.trim(),
          features: planForm.featuresText
            .split(/\r?\n|,/)
            .map((s) => s.trim())
            .filter(Boolean),
          active: planForm.active,
          sortOrder: Number(planForm.sortOrder) || 1,
        };
        const saved = await saveVipPlan(payload);
        onNotify("ok", `Đã lưu gói VIP "${saved.name}".`);
        setPlanForm(EMPTY_PLAN);
        setPlanOpen(false);
        onMutated();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được gói VIP.");
      } finally {
        setSavingPlan(false);
      }
    },
    [canCreate, canEdit, onMutated, onNotify, planForm, savingPlan],
  );

  const handleTogglePlan = useCallback(
    async (plan: VipPlan) => {
      if (!canEdit) return;
      try {
        await saveVipPlan({
          id: plan.id,
          code: plan.code,
          name: plan.name,
          priceVnd: plan.priceVnd,
          durationDays: plan.durationDays,
          badge: plan.badge ?? "",
          description: plan.description ?? "",
          features: plan.features ?? [],
          active: !plan.active,
          sortOrder: plan.sortOrder ?? 1,
        });
        onNotify("ok", `${plan.active ? "Đã ẩn" : "Đã mở bán"} gói ${plan.name}.`);
        onMutated();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không đổi được trạng thái gói.");
      }
    },
    [canEdit, onMutated, onNotify],
  );

  const handleDeletePlan = useCallback(
    async (plan: VipPlan) => {
      if (!canDelete) return;
      try {
        await deleteVipPlan(plan.id);
        onNotify("ok", `Đã xoá gói VIP "${plan.name}".`);
        onMutated();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được gói VIP.");
      }
    },
    [canDelete, onMutated, onNotify],
  );

  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-fg">Gói VIP Thành viên ({plans.length})</h3>
            <p className="text-xs text-muted">Thiết lập giá cước, thời hạn và quyền lợi nâng cấp VIP.</p>
          </div>
          {canCreate && (
            <button
              type="button"
              onClick={() => {
                setPlanForm(EMPTY_PLAN);
                setPlanOpen((v) => !v);
              }}
              className="rounded-full bg-brand px-3.5 py-1.5 text-xs font-bold text-brand-fg hover:brightness-110"
            >
              {planOpen ? "Đóng form" : "+ Thêm gói VIP"}
            </button>
          )}
        </div>

        {planOpen && (canCreate || canEdit) && (
          <form
            onSubmit={handleSavePlan}
            className="grid gap-3 rounded-xl border border-brand/35 bg-canvas/70 p-4 text-xs sm:grid-cols-2"
          >
            <label className="block">
              <span className="text-muted">Mã gói (planCode)</span>
              <input
                required
                value={planForm.code}
                onChange={(e) => setPlanForm((p) => ({ ...p, code: e.target.value }))}
                placeholder="vip_30d"
                className={`${INPUT_CLS} font-mono`}
              />
            </label>
            <label className="block">
              <span className="text-muted">Tên hiển thị</span>
              <input
                required
                value={planForm.name}
                onChange={(e) => setPlanForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="VIP Tháng"
                className={INPUT_CLS}
              />
            </label>
            <label className="block">
              <span className="text-muted">Giá (VNĐ)</span>
              <input
                type="number"
                min={0}
                step={1000}
                value={planForm.priceVnd}
                onChange={(e) => setPlanForm((p) => ({ ...p, priceVnd: Number(e.target.value) }))}
                className={INPUT_CLS}
              />
            </label>
            <label className="block">
              <span className="text-muted">Thời hạn (ngày)</span>
              <input
                type="number"
                min={1}
                max={3650}
                value={planForm.durationDays}
                onChange={(e) => setPlanForm((p) => ({ ...p, durationDays: Number(e.target.value) }))}
                className={INPUT_CLS}
              />
            </label>
            <label className="block">
              <span className="text-muted">Nhãn nổi bật</span>
              <input
                value={planForm.badge}
                onChange={(e) => setPlanForm((p) => ({ ...p, badge: e.target.value }))}
                placeholder="Phổ biến"
                className={INPUT_CLS}
              />
            </label>
            <label className="block">
              <span className="text-muted">Thứ tự sắp xếp</span>
              <input
                type="number"
                min={0}
                value={planForm.sortOrder}
                onChange={(e) => setPlanForm((p) => ({ ...p, sortOrder: Number(e.target.value) }))}
                className={INPUT_CLS}
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-muted">Mô tả ngắn gói VIP</span>
              <input
                value={planForm.description}
                onChange={(e) => setPlanForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Trải nghiệm xem phim không quảng cáo..."
                className={INPUT_CLS}
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-muted">Quyền lợi (mỗi dòng 1 mục)</span>
              <textarea
                rows={2}
                value={planForm.featuresText}
                onChange={(e) => setPlanForm((p) => ({ ...p, featuresText: e.target.value }))}
                className={INPUT_CLS}
              />
            </label>
            <label className="flex items-center gap-2 sm:col-span-2">
              <input
                type="checkbox"
                checked={planForm.active}
                onChange={(e) => setPlanForm((p) => ({ ...p, active: e.target.checked }))}
              />
              <span className="text-fg">Đang mở bán / hiển thị cho người dùng</span>
            </label>
            <div className="flex gap-2 sm:col-span-2">
              <button
                type="submit"
                disabled={savingPlan}
                className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg disabled:opacity-45"
              >
                {savingPlan ? "Đang lưu…" : planForm.id ? "Cập nhật gói" : "Tạo gói VIP"}
              </button>
              <button
                type="button"
                onClick={() => setPlanOpen(false)}
                className="rounded-full bg-chip px-4 py-2 text-muted hover:text-fg"
              >
                Huỷ
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2.5">
          {plans.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted">
              Chưa có gói VIP nào được cấu hình.
            </p>
          ) : (
            plans.map((plan) => (
              <div
                key={plan.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-canvas/60 p-3.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-fg">{plan.name}</span>
                    <code className="rounded bg-chip px-1.5 py-0.5 text-[10px] text-muted">
                      {plan.code}
                    </code>
                    {plan.badge && (
                      <span className="rounded-full bg-brand/20 px-2 py-0.5 text-[10px] font-bold text-brand">
                        {plan.badge}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 font-semibold tabular-nums text-brand">
                    {formatVnd(plan.priceVnd)}{" "}
                    <span className="font-normal text-muted">/ {plan.durationDays} ngày</span>
                  </p>
                  {plan.features && plan.features.length > 0 && (
                    <p className="mt-1 line-clamp-1 text-[11px] text-muted">
                      {plan.features.join(" · ")}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => void handleTogglePlan(plan)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                        plan.active ? "bg-emerald-500/15 text-emerald-400" : "bg-chip text-muted"
                      }`}
                    >
                      {plan.active ? "Đang bật" : "Đang ẩn"}
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => startEditPlan(plan)}
                      className="rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-fg hover:border-brand/40"
                    >
                      Sửa
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      aria-label={`Xoá gói ${plan.name}`}
                      onClick={() => void handleDeletePlan(plan)}
                      className="grid size-7 place-items-center rounded-full text-muted hover:bg-surface-hover hover:text-red-400"
                    >
                      <TrashIcon width={13} height={13} />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      <PartnerContractsSection
        user={user}
        contracts={contracts}
        onNotify={onNotify}
        onMutated={onMutated}
      />
    </div>
  );
}
