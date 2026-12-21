"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { CheckIcon } from "@/components/ui/icons";

export interface PublicVipPlan {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  durationDays: number;
  priceVnd: number;
  features?: string[];
  highlighted?: boolean;
  badge?: string | null;
  active: boolean;
  sortOrder?: number;
}

interface RedeemResult {
  planCode?: string;
  durationDays?: number;
  vipExpiresAt?: string | null;
}

interface VipOrder {
  id: string;
  code?: string | null;
  orderCode?: string | null;
  referenceCode?: string | null;
  planCode: string;
  planName?: string | null;
  durationDays?: number;
  amountVnd: number;
  status: string;
  note?: string | null;
  createdAt?: string | null;
}

function extractOrders(raw: unknown): VipOrder[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object"
      ? ((raw as Record<string, unknown>).items ??
        (raw as Record<string, unknown>).orders ??
        [])
      : [];
  if (!Array.isArray(list)) return [];
  const out: VipOrder[] = [];
  for (let i = 0; i < list.length; i += 1) {
    const entry = list[i];
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === "string" && item.id.trim() ? item.id.trim() : `order-${i}`;
    out.push({
      id,
      code: typeof item.code === "string" ? item.code : null,
      orderCode: typeof item.orderCode === "string" ? item.orderCode : null,
      referenceCode: typeof item.referenceCode === "string" ? item.referenceCode : null,
      planCode: typeof item.planCode === "string" ? item.planCode : "",
      planName: typeof item.planName === "string" ? item.planName : null,
      durationDays: typeof item.durationDays === "number" ? item.durationDays : undefined,
      amountVnd: typeof item.amountVnd === "number" ? item.amountVnd : 0,
      status: typeof item.status === "string" ? item.status : "pending",
      note: typeof item.note === "string" ? item.note : null,
      createdAt: typeof item.createdAt === "string" ? item.createdAt : null,
    });
  }
  return out;
}

function orderStatusMeta(status: string): { label: string; className: string } {
  const norm = status.trim().toLowerCase();
  if (norm === "confirmed" || norm === "approved" || norm === "completed" || norm === "paid") {
    return {
      label: "Đã xác nhận",
      className: "border-emerald-500/40 bg-emerald-500/15 text-emerald-400",
    };
  }
  if (norm === "rejected" || norm === "cancelled" || norm === "canceled" || norm === "failed") {
    return {
      label: "Đã huỷ / Từ chối",
      className: "border-red-500/40 bg-red-500/15 text-red-400",
    };
  }
  return {
    label: "Chờ xác nhận",
    className: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  };
}

function formatExpiry(raw: string | null | undefined): string {
  if (!raw) return "Không giới hạn";
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return raw;
  return new Intl.DateTimeFormat("vi-VN", { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(parsed),
  );
}

function formatPriceVnd(priceVnd: number): string {
  if (!Number.isFinite(priceVnd) || priceVnd <= 0) return "Miễn phí";
  return `${new Intl.NumberFormat("vi-VN").format(priceVnd)} đ`;
}

/** Bang trang thai VIP, form nhap Giftcode va danh sach goi VIP tai trang /ho-so. */
export function VipMembershipPanel() {
  const { mode, user, vipActive, vipExpiresAt, tier, refreshSession, pulseNow } =
    useViewerSession();

  const [plans, setPlans] = useState<PublicVipPlan[]>([]);
  const [plansLoading, setPlansLoading] = useState(true);
  const [orders, setOrders] = useState<VipOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [orderingPlanCode, setOrderingPlanCode] = useState<string | null>(null);
  const [orderFeedback, setOrderFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [giftcode, setGiftcode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<PublicVipPlan | null>(null);

  const loadOrders = useCallback(async () => {
    if (mode !== "user") {
      setOrders([]);
      return;
    }
    setOrdersLoading(true);
    try {
      const res = await fetch("/api/monetization/orders", { cache: "no-store" });
      if (!res.ok) {
        if (res.status === 404) setOrders([]);
        return;
      }
      const json = (await res.json().catch(() => null)) as { data?: unknown } | null;
      setOrders(extractOrders(json?.data));
    } catch {
      // Giu nguyen danh sach don hien tai neu mang tam gian doan.
    } finally {
      setOrdersLoading(false);
    }
  }, [mode]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/monetization/plans", { cache: "no-store" })
      .then((res) => res.json().catch(() => null))
      .then((json: { data?: unknown } | null) => {
        if (cancelled) return;
        const list = Array.isArray(json?.data) ? (json.data as PublicVipPlan[]) : [];
        setPlans(list.filter((p) => p && p.active !== false).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)));
      })
      .catch(() => {
        if (!cancelled) setPlans([]);
      })
      .finally(() => {
        if (!cancelled) setPlansLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (mode !== "user") return;
    let cancelled = false;
    fetch("/api/monetization/orders", { cache: "no-store" })
      .then((res) => (res.ok ? res.json().catch(() => null) : null))
      .then((json: { data?: unknown } | null) => {
        if (!cancelled && json) setOrders(extractOrders(json.data));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [mode]);

  const handleCreateOrder = useCallback(
    async (plan: PublicVipPlan) => {
      if (mode !== "user" || orderingPlanCode) return;
      setOrderingPlanCode(plan.code);
      setOrderFeedback(null);
      try {
        const res = await fetch("/api/monetization/orders", {
          method: "POST",
          cache: "no-store",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ planCode: plan.code, planId: plan.id }),
        });
        const json = (await res.json().catch(() => null)) as {
          data?: Partial<VipOrder> | null;
          message?: string;
        } | null;

        if (!res.ok) {
          setOrderFeedback({
            kind: "err",
            text: json?.message?.trim() || "Không tạo được đơn đặt mua gói VIP.",
          });
          return;
        }

        const refCode =
          json?.data?.referenceCode || json?.data?.orderCode || json?.data?.code || json?.data?.id;
        setSelectedPlan(plan);
        setOrderFeedback({
          kind: "ok",
          text: refCode
            ? `Đã tạo đơn mua gói ${plan.name} (Mã đơn: ${refCode}). Vui lòng chuyển khoản hoặc mở Hỗ trợ để xác nhận.`
            : `Đã tạo đơn mua gói ${plan.name}. Vui lòng mở Hỗ trợ để hoàn tất thanh toán.`,
        });
        await loadOrders();
      } catch {
        setOrderFeedback({
          kind: "err",
          text: "Không kết nối được tới máy chủ khi tạo đơn VIP.",
        });
      } finally {
        setOrderingPlanCode(null);
      }
    },
    [loadOrders, mode, orderingPlanCode],
  );

  const openSupportDrawer = useCallback(() => {
    window.dispatchEvent(new CustomEvent("rapphim:open-support"));
  }, []);

  const handleRedeem = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const cleanCode = giftcode.trim();
      if (!cleanCode || submitting) return;
      setSubmitting(true);
      setFeedback(null);
      try {
        const res = await fetch("/api/auth/redeem-giftcode", {
          method: "POST",
          cache: "no-store",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code: cleanCode }),
        });
        const json = (await res.json().catch(() => null)) as { data?: RedeemResult; message?: string } | null;
        if (!res.ok) {
          setFeedback({ kind: "err", text: json?.message?.trim() || "Mã Giftcode không hợp lệ hoặc đã hết lượt sử dụng." });
          return;
        }
        const result = json?.data;
        setGiftcode("");
        await refreshSession();
        await pulseNow(true);
        window.dispatchEvent(new CustomEvent("rapphim:config-sync"));
        const daysText = result?.durationDays && result.durationDays > 0 ? ` (+${result.durationDays} ngày)` : "";
        const expText = result?.vipExpiresAt ? ` · Hết hạn: ${formatExpiry(result.vipExpiresAt)}` : "";
        setFeedback({ kind: "ok", text: `Kích hoạt Giftcode thành công${daysText}! Trạng thái VIP và quảng cáo đã được cập nhật${expText}.` });
      } catch {
        setFeedback({ kind: "err", text: "Không kết nối được tới máy chủ để kiểm tra Giftcode." });
      } finally {
        setSubmitting(false);
      }
    },
    [giftcode, pulseNow, refreshSession, submitting],
  );

  const statusSummary = useMemo(() => {
    if (mode !== "user") {
      return {
        badge: "Tài khoản Khách",
        badgeClass: "border-border bg-chip text-muted",
        title: "Đăng nhập để nâng cấp VIP & nhập Giftcode",
        subtitle: "Phiên Khách chỉ lưu lịch sử trên trình duyệt này. Đăng nhập thành viên để kích hoạt đặc quyền VIP không quảng cáo.",
      };
    }
    if (vipActive) {
      return {
        badge: "VIP Đang Hoạt Động",
        badgeClass: "border-brand/50 bg-brand/15 text-brand",
        title: `Đặc quyền VIP đang bật (${tier.toUpperCase()})`,
        subtitle: `Thời hạn VIP: ${formatExpiry(vipExpiresAt)}. Quảng cáo được tự động ẩn trên toàn hệ thống.`,
      };
    }
    return {
      badge: "Tài khoản Thường",
      badgeClass: "border-border bg-chip text-fg",
      title: "Bạn đang dùng gói Thành viên Thường",
      subtitle: "Nhập Giftcode VIP hoặc chọn một gói bên dưới để mở khóa trải nghiệm xem phim không quảng cáo.",
    };
  }, [mode, tier, vipActive, vipExpiresAt]);

  return (
    <section className="ux motion-fade-up mt-8 rounded-2xl border border-border bg-surface/95 p-5 shadow-lg sm:p-6">
      <div className="flex flex-col gap-4 border-b border-border pb-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1 space-y-1.5">
          <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-xs font-bold ${statusSummary.badgeClass}`}>
            <svg viewBox="0 0 24 24" className="size-3.5 fill-current" aria-hidden="true">
              <path d="M5 16L3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5zm0 2h14v2H5v-2z" />
            </svg>
            {statusSummary.badge}
          </span>
          <h2 className="text-lg font-bold text-fg">{statusSummary.title}</h2>
          <p className="text-sm text-muted">{statusSummary.subtitle}</p>
        </div>

        {mode === "user" ? (
          <form onSubmit={handleRedeem} className="flex w-full min-w-0 flex-col gap-2 sm:flex-row lg:w-auto lg:shrink-0">
            <input
              type="text"
              value={giftcode}
              onChange={(event) => setGiftcode(event.target.value.toUpperCase())}
              placeholder="Nhập mã Giftcode VIP..."
              maxLength={48}
              disabled={submitting}
              aria-label="Mã Giftcode VIP"
              className="h-10 w-full min-w-0 rounded-xl border border-border bg-canvas px-3.5 text-sm font-medium tracking-wider text-fg outline-none placeholder:tracking-normal placeholder:text-muted focus:border-brand disabled:opacity-50 sm:flex-1 lg:w-56 lg:flex-none"
            />
            <button
              type="submit"
              disabled={submitting || giftcode.trim().length === 0}
              className="motion-btn motion-sweep h-10 shrink-0 whitespace-nowrap rounded-xl bg-brand px-4 text-sm font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
            >
              {submitting ? "Đang kiểm tra..." : "Kích hoạt Giftcode"}
            </button>
          </form>
        ) : (
          <Link href="/login?next=/ho-so" className="motion-btn motion-sweep inline-flex h-10 shrink-0 items-center justify-center rounded-xl bg-brand px-5 text-sm font-bold text-brand-fg hover:brightness-110">
            Đăng nhập để kích hoạt VIP
          </Link>
        )}
      </div>

      {feedback && (
        <p role={feedback.kind === "err" ? "alert" : "status"} className={`mt-4 rounded-xl border px-4 py-2.5 text-sm ${feedback.kind === "ok" ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400" : "border-red-500/40 bg-red-500/10 text-red-400"}`}>
          {feedback.text}
        </p>
      )}

      <div className="mt-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold uppercase tracking-wider text-fg">Các gói VIP</h3>
          {mode === "user" && (
            <button type="button" onClick={openSupportDrawer} className="text-xs font-semibold text-brand hover:underline">
              Cần hỗ trợ thanh toán?
            </button>
          )}
        </div>

        {plansLoading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="skeleton h-40 rounded-xl" />
            <div className="skeleton h-40 rounded-xl" />
          </div>
        ) : plans.length === 0 ? (
          <p className="rounded-xl border border-border bg-canvas/50 px-4 py-5 text-sm text-muted">
            Hiện chưa có gói VIP nào được mở bán công khai. Bạn vẫn có thể sử dụng mã Giftcode nếu có.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {plans.map((plan) => {
              const isHighlighted = Boolean(plan.highlighted || plan.badge?.trim());
              const badgeText = plan.badge?.trim() || (plan.highlighted ? "Nổi bật" : "");
              const features = Array.isArray(plan.features) ? plan.features.filter(Boolean) : [];
              return (
                <div key={plan.id || plan.code} className={`flex flex-col justify-between rounded-xl border p-4 transition ${isHighlighted ? "border-brand/55 bg-brand/10" : "border-border bg-canvas/55 hover:border-border/80"}`}>
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h4 className="text-base font-bold text-fg">{plan.name}</h4>
                        <p className="text-xs text-muted">{plan.durationDays > 0 ? `${plan.durationDays} ngày sử dụng` : "Thời hạn linh hoạt"}</p>
                      </div>
                      {badgeText && <span className="rounded-full bg-brand px-2.5 py-0.5 text-[10px] font-bold uppercase text-brand-fg">{badgeText}</span>}
                    </div>
                    <p className="mt-3 text-xl font-extrabold text-brand">{formatPriceVnd(plan.priceVnd)}</p>
                    {plan.description && <p className="mt-1.5 text-xs leading-5 text-muted">{plan.description}</p>}
                    {features.length > 0 && (
                      <ul className="mt-3 space-y-1.5 text-xs text-fg/90">
                        {features.map((feat, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <CheckIcon width={14} height={14} className="mt-0.5 shrink-0 text-brand" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <div className="mt-4 space-y-2 border-t border-border/60 pt-3">
                    {mode === "user" ? (
                      <>
                        <button
                          type="button"
                          disabled={Boolean(orderingPlanCode)}
                          onClick={() => void handleCreateOrder(plan)}
                          className={`w-full rounded-lg px-3 py-2 text-xs font-bold transition disabled:opacity-55 ${
                            isHighlighted
                              ? "bg-brand text-brand-fg hover:brightness-110"
                              : "bg-brand/90 text-brand-fg hover:brightness-110"
                          }`}
                        >
                          {orderingPlanCode === plan.code ? "Đang tạo đơn..." : "Đặt mua gói VIP"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedPlan(plan)}
                          className="w-full rounded-lg bg-chip px-3 py-1.5 text-[11px] font-semibold text-fg transition hover:bg-chip-hover"
                        >
                          {plan.priceVnd > 0 ? "Hướng dẫn thanh toán VietQR" : "Yêu cầu kích hoạt"}
                        </button>
                      </>
                    ) : (
                      <Link href="/login?next=/ho-so" className="block w-full rounded-lg bg-chip px-3 py-2 text-center text-xs font-semibold text-fg transition hover:bg-chip-hover">
                        Đăng nhập để đăng ký
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {orderFeedback && (
        <p
          role={orderFeedback.kind === "err" ? "alert" : "status"}
          className={`mt-4 rounded-xl border px-4 py-2.5 text-sm ${
            orderFeedback.kind === "ok"
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
              : "border-red-500/40 bg-red-500/10 text-red-400"
          }`}
        >
          {orderFeedback.text}
        </p>
      )}

      {selectedPlan && mode === "user" && (
        <div className="mt-4 flex flex-wrap items-start justify-between gap-2 rounded-xl border border-brand/40 bg-canvas/80 p-4 text-sm">
          <div>
            <p className="font-bold text-fg">Đăng ký gói {selectedPlan.name} ({formatPriceVnd(selectedPlan.priceVnd)})</p>
            <p className="mt-1 text-xs leading-5 text-muted">
              Mở hộp thoại Hỗ trợ để nhận mã VietQR chính chủ từ quản trị viên. Nội dung chuyển khoản:{" "}
              <code className="rounded bg-chip px-1.5 py-0.5 text-fg">VIP {selectedPlan.code} {user?.email ?? ""}</code>.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={openSupportDrawer} className="rounded-lg bg-brand px-3.5 py-1.5 text-xs font-bold text-brand-fg transition hover:brightness-110">
              Mở hộp thoại Hỗ trợ
            </button>
            <button type="button" onClick={() => setSelectedPlan(null)} className="rounded-lg bg-chip px-3 py-1.5 text-xs font-semibold text-muted hover:text-fg">
              Đóng
            </button>
          </div>
        </div>
      )}

      {mode === "user" && (
        <div className="mt-6 border-t border-border pt-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold uppercase tracking-wider text-fg">
              Đơn nâng cấp VIP của bạn
            </h3>
            <button
              type="button"
              disabled={ordersLoading}
              onClick={() => void loadOrders()}
              className="rounded-full bg-chip px-3 py-1 text-[11px] font-semibold text-fg transition hover:bg-chip-hover disabled:opacity-50"
            >
              {ordersLoading ? "Đang tải..." : "Làm mới"}
            </button>
          </div>

          {ordersLoading && orders.length === 0 ? (
            <div className="skeleton h-24 rounded-xl" />
          ) : orders.length === 0 ? (
            <p className="rounded-xl border border-border bg-canvas/50 px-4 py-4 text-xs text-muted">
              Bạn chưa có đơn nâng cấp VIP nào. Nhấn &ldquo;Đặt mua gói VIP&rdquo; ở gói bạn muốn để tạo đơn.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-border bg-canvas/55">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-[11px] uppercase tracking-wider text-muted">
                    <th className="px-3.5 py-2.5 font-semibold">Mã đơn</th>
                    <th className="px-3.5 py-2.5 font-semibold">Gói VIP</th>
                    <th className="px-3.5 py-2.5 font-semibold">Số tiền</th>
                    <th className="px-3.5 py-2.5 font-semibold">Trạng thái</th>
                    <th className="px-3.5 py-2.5 font-semibold">Thời gian</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {orders.map((order) => {
                    const statusBadge = orderStatusMeta(order.status);
                    const codeDisplay = order.referenceCode || order.orderCode || order.code || order.id;
                    return (
                      <tr key={order.id} className="hover:bg-surface-hover/45">
                        <td className="px-3.5 py-2.5 font-mono text-[11px] font-semibold text-fg">
                          {codeDisplay}
                        </td>
                        <td className="px-3.5 py-2.5 text-fg">
                          <span className="font-semibold">{order.planName || order.planCode || "Gói VIP"}</span>
                          {order.durationDays ? (
                            <span className="ml-1.5 text-muted">({order.durationDays} ngày)</span>
                          ) : null}
                        </td>
                        <td className="px-3.5 py-2.5 font-semibold text-brand">
                          {formatPriceVnd(order.amountVnd)}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <span
                            className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${statusBadge.className}`}
                          >
                            {statusBadge.label}
                          </span>
                        </td>
                        <td className="px-3.5 py-2.5 text-muted" suppressHydrationWarning>
                          {order.createdAt ? formatExpiry(order.createdAt) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
