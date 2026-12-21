"use client";

import { useCallback, useState, type FormEvent } from "react";

import { TrashIcon } from "@/components/ui/icons";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { deletePartnerContract, savePartnerContract } from "../shared/ops-monetization-api";
import {
  formatVnd,
  type AdContractStatus,
  type AdPartnerContract,
  type AdPartnerContractInput,
} from "../shared/ops-monetization-types";

interface PartnerContractsSectionProps {
  user: AdminAuthUser;
  contracts: AdPartnerContract[];
  onNotify: (kind: "ok" | "err", text: string) => void;
  onMutated: () => void;
}

const EMPTY_CONTRACT = {
  id: "",
  partnerName: "",
  contactInfo: "",
  placement: "header_banner",
  monthlyFeeVnd: 5000000,
  startDate: "",
  endDate: "",
  status: "active" as AdContractStatus,
  linkedAdId: "",
  note: "",
};

const CONTRACT_STATUS_BADGES: Record<string, { label: string; cls: string }> = {
  active: { label: "Hiệu lực", cls: "bg-emerald-500/15 text-emerald-400" },
  paused: { label: "Tạm dừng", cls: "bg-amber-500/20 text-amber-300" },
  ended: { label: "Đã kết thúc", cls: "bg-chip text-muted" },
};

const INPUT_CLS =
  "mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-fg outline-none focus:border-brand/60";

export function PartnerContractsSection({
  user,
  contracts,
  onNotify,
  onMutated,
}: PartnerContractsSectionProps) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_CONTRACT);
  const [saving, setSaving] = useState(false);

  const canCreate = hasAdminPerm(user, "users", "create");
  const canEdit = hasAdminPerm(user, "users", "edit");
  const canDelete = hasAdminPerm(user, "users", "delete");

  const startEdit = useCallback((c: AdPartnerContract) => {
    const status: AdContractStatus =
      c.status === "paused" || c.status === "ended" ? c.status : "active";
    setForm({
      id: c.id,
      partnerName: c.partnerName,
      contactInfo: c.contactInfo ?? "",
      placement: c.placement || "header_banner",
      monthlyFeeVnd: c.monthlyFeeVnd,
      startDate: c.startAt ? c.startAt.slice(0, 10) : "",
      endDate: c.endAt ? c.endAt.slice(0, 10) : "",
      status,
      linkedAdId: c.linkedAdId ?? "",
      note: c.note ?? "",
    });
    setOpen(true);
  }, []);

  const handleSave = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (saving || (!canCreate && !canEdit)) return;
      if (!form.partnerName.trim()) {
        onNotify("err", "Vui lòng nhập tên đối tác quảng cáo.");
        return;
      }
      setSaving(true);
      try {
        const payload: AdPartnerContractInput = {
          ...(form.id ? { id: form.id } : {}),
          partnerName: form.partnerName.trim(),
          contactInfo: form.contactInfo.trim(),
          placement: form.placement.trim() || "header_banner",
          monthlyFeeVnd: Math.max(0, Math.round(Number(form.monthlyFeeVnd) || 0)),
          startAt: form.startDate ? `${form.startDate}T00:00:00Z` : null,
          endAt: form.endDate ? `${form.endDate}T23:59:59Z` : null,
          status: form.status,
          ...(form.linkedAdId.trim() ? { linkedAdId: form.linkedAdId.trim() } : {}),
          note: form.note.trim(),
        };
        const saved = await savePartnerContract(payload);
        onNotify("ok", `Đã lưu hợp đồng đối tác "${saved.partnerName}".`);
        setForm(EMPTY_CONTRACT);
        setOpen(false);
        onMutated();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được hợp đồng.");
      } finally {
        setSaving(false);
      }
    },
    [canCreate, canEdit, form, onMutated, onNotify, saving],
  );

  const handleToggle = useCallback(
    async (c: AdPartnerContract) => {
      if (!canEdit) return;
      const nextStatus: AdContractStatus = c.status === "active" ? "paused" : "active";
      try {
        await savePartnerContract({
          id: c.id,
          partnerName: c.partnerName,
          contactInfo: c.contactInfo ?? "",
          placement: c.placement,
          monthlyFeeVnd: c.monthlyFeeVnd,
          startAt: c.startAt ?? null,
          endAt: c.endAt ?? null,
          status: nextStatus,
          ...(c.linkedAdId ? { linkedAdId: c.linkedAdId } : {}),
          note: c.note ?? "",
        });
        onNotify(
          "ok",
          `${nextStatus === "paused" ? "Đã tạm dừng" : "Đã kích hoạt"} hợp đồng ${c.partnerName}.`,
        );
        onMutated();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không đổi được trạng thái.");
      }
    },
    [canEdit, onMutated, onNotify],
  );

  const handleDelete = useCallback(
    async (c: AdPartnerContract) => {
      if (!canDelete) return;
      try {
        await deletePartnerContract(c.id);
        onNotify("ok", `Đã xoá hợp đồng "${c.partnerName}".`);
        onMutated();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được hợp đồng.");
      }
    },
    [canDelete, onMutated, onNotify],
  );

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-fg">Hợp đồng Đối tác Quảng cáo ({contracts.length})</h3>
          <p className="text-xs text-muted">Theo dõi vị trí thuê, phí tháng và thời hạn hợp đồng.</p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => {
              setForm(EMPTY_CONTRACT);
              setOpen((v) => !v);
            }}
            className="rounded-full bg-brand px-3.5 py-1.5 text-xs font-bold text-brand-fg hover:brightness-110"
          >
            {open ? "Đóng form" : "+ Thêm hợp đồng"}
          </button>
        )}
      </div>

      {open && (canCreate || canEdit) && (
        <form
          onSubmit={handleSave}
          className="grid gap-3 rounded-xl border border-brand/35 bg-canvas/70 p-4 text-xs sm:grid-cols-2"
        >
          <label className="block">
            <span className="text-muted">Tên đối tác</span>
            <input required value={form.partnerName} onChange={(e) => setForm((c) => ({ ...c, partnerName: e.target.value }))} placeholder="Nhà tài trợ ABC" className={INPUT_CLS} />
          </label>
          <label className="block">
            <span className="text-muted">Liên hệ (Telegram / Email)</span>
            <input value={form.contactInfo} onChange={(e) => setForm((c) => ({ ...c, contactInfo: e.target.value }))} placeholder="@partner_ads" className={INPUT_CLS} />
          </label>
          <label className="block">
            <span className="text-muted">Vị trí đặt quảng cáo</span>
            <input required value={form.placement} onChange={(e) => setForm((c) => ({ ...c, placement: e.target.value }))} placeholder="header_banner" className={`${INPUT_CLS} font-mono`} />
          </label>
          <label className="block">
            <span className="text-muted">Phí hàng tháng (VNĐ)</span>
            <input type="number" min={0} step={50000} value={form.monthlyFeeVnd} onChange={(e) => setForm((c) => ({ ...c, monthlyFeeVnd: Number(e.target.value) }))} className={INPUT_CLS} />
          </label>
          <label className="block">
            <span className="text-muted">Ngày bắt đầu</span>
            <input type="date" value={form.startDate} onChange={(e) => setForm((c) => ({ ...c, startDate: e.target.value }))} className={INPUT_CLS} />
          </label>
          <label className="block">
            <span className="text-muted">Ngày kết thúc</span>
            <input type="date" value={form.endDate} onChange={(e) => setForm((c) => ({ ...c, endDate: e.target.value }))} className={INPUT_CLS} />
          </label>
          <label className="block">
            <span className="text-muted">Trạng thái</span>
            <select value={form.status} onChange={(e) => setForm((c) => ({ ...c, status: e.target.value as AdContractStatus }))} className={INPUT_CLS}>
              <option value="active">Đang hiệu lực</option>
              <option value="paused">Tạm dừng</option>
              <option value="ended">Đã kết thúc</option>
            </select>
          </label>
          <label className="block">
            <span className="text-muted">Ghi chú hợp đồng</span>
            <input value={form.note} onChange={(e) => setForm((c) => ({ ...c, note: e.target.value }))} placeholder="Thanh toán đầu tháng..." className={INPUT_CLS} />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" disabled={saving} className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg disabled:opacity-45">
              {saving ? "Đang lưu…" : form.id ? "Cập nhật hợp đồng" : "Lưu hợp đồng"}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-full bg-chip px-4 py-2 text-muted hover:text-fg">
              Huỷ
            </button>
          </div>
        </form>
      )}

      <div className="space-y-2.5">
        {contracts.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted">
            Chưa có hợp đồng đối tác quảng cáo nào.
          </p>
        ) : (
          contracts.map((c) => {
            const badge = CONTRACT_STATUS_BADGES[c.status] ?? CONTRACT_STATUS_BADGES.active;
            return (
              <div key={c.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-border bg-canvas/60 p-3.5 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-fg">{c.partnerName}</span>
                    <code className="rounded bg-chip px-1.5 py-0.5 text-[10px] text-muted">{c.placement}</code>
                  </div>
                  <p className="mt-1 font-semibold tabular-nums text-emerald-400">
                    {formatVnd(c.monthlyFeeVnd)} <span className="font-normal text-muted">/ tháng</span>
                  </p>
                  <p className="mt-1 text-[11px] text-muted">
                    {c.startAt ? c.startAt.slice(0, 10) : "—"} → {c.endAt ? c.endAt.slice(0, 10) : "Không thời hạn"}
                    {c.contactInfo ? ` · ${c.contactInfo}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {canEdit && (
                    <button type="button" onClick={() => void handleToggle(c)} className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${badge.cls}`}>
                      {badge.label}
                    </button>
                  )}
                  {canEdit && (
                    <button type="button" onClick={() => startEdit(c)} className="rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-fg hover:border-brand/40">
                      Sửa
                    </button>
                  )}
                  {canDelete && (
                    <button type="button" aria-label={`Xoá hợp đồng ${c.partnerName}`} onClick={() => void handleDelete(c)} className="grid size-7 place-items-center rounded-full text-muted hover:bg-surface-hover hover:text-red-400">
                      <TrashIcon width={13} height={13} />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
