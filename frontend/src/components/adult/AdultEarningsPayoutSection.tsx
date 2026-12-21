"use client";

import { AlertCircle, Building2, Coins, Landmark, Megaphone, Wallet } from "lucide-react";
import { useCallback, useMemo, useState, type FormEvent } from "react";

import { AdultApiError, requestAdultPayout } from "@/lib/adult-api";
import type {
  AdultEarningsSummary,
  AdultPayoutMethod,
  BankChannel,
  CryptoChannel,
} from "@/lib/adult-types";

interface AdultEarningsPayoutSectionProps {
  earnings: AdultEarningsSummary | null;
  onUpdated: (next: AdultEarningsSummary) => void;
  onToast: (toast: { kind: "ok" | "err"; text: string }) => void;
}

const DEFAULT_WALLETS = ["MoMo", "ZaloPay", "VNPay", "Viettel Money", "ShopeePay"];

const PAYOUT_STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: { label: "Đang chờ", cls: "border-amber-500/40 bg-amber-500/15 text-amber-300" },
  APPROVED: { label: "Đã duyệt", cls: "border-sky-500/40 bg-sky-500/15 text-sky-300" },
  PAID: { label: "Đã chuyển tiền", cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300" },
  REJECTED: { label: "Từ chối", cls: "border-rose-500/40 bg-rose-500/15 text-rose-300" },
};

export function AdultEarningsPayoutSection({
  earnings,
  onUpdated,
  onToast,
}: AdultEarningsPayoutSectionProps) {
  const enabledEwallets = useMemo(
    () =>
      Array.isArray(earnings?.enabledEwallets)
        ? earnings.enabledEwallets
        : earnings?.supportedWallets && earnings.supportedWallets.length > 0
          ? earnings.supportedWallets
          : DEFAULT_WALLETS,
    [earnings?.enabledEwallets, earnings?.supportedWallets],
  );
  const enabledBanks = useMemo<BankChannel[]>(
    () => (earnings?.banks ?? []).filter((b) => b.enabled !== false),
    [earnings?.banks],
  );
  const enabledCryptos = useMemo<CryptoChannel[]>(
    () => (earnings?.cryptoChannels ?? []).filter((c) => c.enabled !== false),
    [earnings?.cryptoChannels],
  );

  const defaultMethod: AdultPayoutMethod =
    enabledEwallets.length > 0
      ? "EWALLET"
      : enabledBanks.length > 0
        ? "BANK"
        : enabledCryptos.length > 0
          ? "CRYPTO"
          : "EWALLET";
  const [userSelectedMethod, setMethod] = useState<AdultPayoutMethod | null>(null);
  const method: AdultPayoutMethod =
    userSelectedMethod &&
    ((userSelectedMethod === "EWALLET" && enabledEwallets.length > 0) ||
      (userSelectedMethod === "BANK" && enabledBanks.length > 0) ||
      (userSelectedMethod === "CRYPTO" && enabledCryptos.length > 0))
      ? userSelectedMethod
      : defaultMethod;
  const [selectedEwallet, setSelectedEwallet] = useState<string>(enabledEwallets[0] ?? "MoMo");
  const [selectedBankId, setSelectedBankId] = useState<string>(enabledBanks[0]?.id ?? "");
  const [selectedCryptoId, setSelectedCryptoId] = useState<string>(enabledCryptos[0]?.id ?? "");

  const [accountNumber, setAccountNumber] = useState("");
  const [accountHolder, setAccountHolder] = useState("");
  const [memoTag, setMemoTag] = useState("");
  const [payoutAmount, setPayoutAmount] = useState("");
  const [payoutNote, setPayoutNote] = useState("");
  const [payoutBusy, setPayoutBusy] = useState(false);

  const activeBank =
    enabledBanks.find((b) => b.id === selectedBankId) ?? enabledBanks[0] ?? null;
  const activeCrypto =
    enabledCryptos.find((c) => c.id === selectedCryptoId) ?? enabledCryptos[0] ?? null;
  const activeEwallet = enabledEwallets.includes(selectedEwallet)
    ? selectedEwallet
    : enabledEwallets[0] ?? "MoMo";

  const cryptoRate = Math.max(1000, earnings?.cryptoVndRate ?? 25_500);
  const parsedVnd = Number.parseInt(payoutAmount.replace(/\D/g, ""), 10) || 0;
  const effectiveMinVnd =
    method === "CRYPTO" && activeCrypto
      ? Math.max(earnings?.minPayoutVnd ?? 50000, activeCrypto.minVnd ?? 50000)
      : (earnings?.minPayoutVnd ?? 50000);
  const estimatedCrypto =
    method === "CRYPTO" && activeCrypto && parsedVnd > 0
      ? (parsedVnd / cryptoRate) * Math.max(0, 1 - (activeCrypto.feePct ?? 0) / 100)
      : 0;

  const payoutList = earnings?.payoutEntries ?? earnings?.entries ?? [];
  const payoutEnabled = earnings?.payoutEnabled !== false;
  const payoutNotice = earnings?.payoutNotice?.trim() || "";

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (payoutBusy) return;
      if (!payoutEnabled) {
        onToast({
          kind: "err",
          text: "Chức năng rút tiền hiện đang tạm ngưng bởi quản trị viên.",
        });
        return;
      }
      const maxAvail = earnings?.availableVnd ?? 0;

      if (!Number.isFinite(parsedVnd) || parsedVnd <= 0) {
        onToast({ kind: "err", text: "Vui lòng nhập số tiền muốn rút hợp lệ." });
        return;
      }
      if (parsedVnd < effectiveMinVnd) {
        onToast({
          kind: "err",
          text: `Mức rút tối thiểu cho kênh này là ${effectiveMinVnd.toLocaleString("vi-VN")} ₫.`,
        });
        return;
      }
      if (parsedVnd > maxAvail) {
        onToast({ kind: "err", text: "Số tiền rút vượt quá số dư khả dụng." });
        return;
      }
      if (!accountNumber.trim()) {
        onToast({
          kind: "err",
          text:
            method === "CRYPTO"
              ? "Vui lòng nhập Binance UID hoặc địa chỉ ví nhận Crypto."
              : "Vui lòng nhập số tài khoản / SĐT nhận tiền.",
        });
        return;
      }
      if (method !== "CRYPTO" && !accountHolder.trim()) {
        onToast({ kind: "err", text: "Vui lòng nhập tên chủ tài khoản nhận tiền." });
        return;
      }
      if (method === "CRYPTO" && activeCrypto?.requiresMemo && !memoTag.trim()) {
        onToast({ kind: "err", text: `Mạng ${activeCrypto.network} yêu cầu nhập Memo / Tag.` });
        return;
      }

      setPayoutBusy(true);
      try {
        const providerLabel =
          method === "BANK" && activeBank
            ? `${activeBank.name} (${activeBank.code})`
            : method === "CRYPTO" && activeCrypto
              ? activeCrypto.label
              : activeEwallet;

        const next = await requestAdultPayout({
          amountVnd: parsedVnd,
          payoutMethod: method,
          walletProvider: providerLabel,
          providerCode:
            method === "BANK"
              ? activeBank?.id
              : method === "CRYPTO"
                ? activeCrypto?.id
                : activeEwallet,
          accountNumber: accountNumber.trim(),
          accountHolder:
            accountHolder.trim() || (method === "CRYPTO" ? activeCrypto?.label || "Crypto Holder" : ""),
          network: method === "CRYPTO" ? activeCrypto?.network : undefined,
          coinSymbol: method === "CRYPTO" ? activeCrypto?.coin : undefined,
          memoTag: method === "CRYPTO" && memoTag.trim() ? memoTag.trim() : undefined,
          note: payoutNote.trim() || undefined,
        });
        onUpdated(next);
        setPayoutAmount("");
        setPayoutNote("");
        setMemoTag("");
        onToast({ kind: "ok", text: `Đã gửi lệnh rút tiền qua ${providerLabel} thành công.` });
      } catch (err) {
        onToast({
          kind: "err",
          text: err instanceof AdultApiError ? err.message : "Không gửi được yêu cầu rút tiền.",
        });
      } finally {
        setPayoutBusy(false);
      }
    },
    [
      accountHolder, accountNumber, activeBank, activeCrypto, activeEwallet,
      earnings?.availableVnd, effectiveMinVnd, memoTag, method, onToast, onUpdated,
      parsedVnd, payoutBusy, payoutEnabled, payoutNote,
    ],
  );

  return (
    <div className="space-y-5">
      {!payoutEnabled && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-200"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-400" />
          <div className="space-y-0.5">
            <p className="font-bold">Chức năng rút tiền Uploader đang tạm ngưng</p>
            <p className="text-rose-200/85">
              Quản trị viên tạm khoá tạo lệnh rút tiền mới trong lúc đối soát hoặc bảo trì. Doanh
              thu của bạn vẫn được ghi nhận bình thường.
            </p>
          </div>
        </div>
      )}

      {payoutNotice && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-sky-400/35 bg-sky-500/10 p-4 text-xs text-sky-100">
          <Megaphone className="mt-0.5 size-4 shrink-0 text-sky-400" />
          <div className="space-y-0.5">
            <p className="font-bold text-sky-300">Thông báo từ Quản trị viên</p>
            <p className="whitespace-pre-line text-sky-100/90">{payoutNotice}</p>
          </div>
        </div>
      )}

      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Coins className="size-4 text-amber-400" />
            <h2 className="text-sm font-bold text-fg">Thu nhập &amp; Kênh rút tiền Uploader</h2>
          </div>
          <span className="rounded-full border border-border bg-canvas px-3 py-1 text-[11px] text-muted">
            RPM:{" "}
            <strong className="text-fg">{(earnings?.rpmVnd ?? 0).toLocaleString("vi-VN")} ₫</strong>{" "}
            / 1.000 xem · Tối thiểu:{" "}
            <strong className="text-fg">{effectiveMinVnd.toLocaleString("vi-VN")} ₫</strong>
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-2xl border border-emerald-500/25 bg-canvas/80 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Khả dụng</p>
            <p className="mt-1.5 text-lg font-extrabold text-emerald-300">
              {(earnings?.availableVnd ?? 0).toLocaleString("vi-VN")} ₫
            </p>
          </div>
          <div className="rounded-2xl border border-amber-500/25 bg-canvas/80 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Đang chờ chuyển</p>
            <p className="mt-1.5 text-lg font-extrabold text-amber-300">
              {(earnings?.pendingVnd ?? 0).toLocaleString("vi-VN")} ₫
            </p>
          </div>
          <div className="rounded-2xl border border-sky-500/25 bg-canvas/80 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Đã nhận</p>
            <p className="mt-1.5 text-lg font-extrabold text-sky-300">
              {(earnings?.paidVnd ?? 0).toLocaleString("vi-VN")} ₫
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-canvas/80 p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">Tổng tích luỹ</p>
            <p className="mt-1.5 text-lg font-extrabold text-fg">
              {(earnings?.totalEarnedVnd ?? 0).toLocaleString("vi-VN")} ₫
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "EWALLET" as const, label: "Ví điện tử VN", icon: Wallet, count: enabledEwallets.length },
              { id: "BANK" as const, label: "Ngân hàng VN", icon: Landmark, count: enabledBanks.length },
              { id: "CRYPTO" as const, label: "Crypto / Binance", icon: Building2, count: enabledCryptos.length },
            ].map((item) => {
              const Icon = item.icon;
              const disabled = item.count === 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => setMethod(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition disabled:opacity-40 ${
                    method === item.id
                      ? "border-sky-400 bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/50"
                      : "border-border bg-canvas text-muted hover:text-fg"
                  }`}
                >
                  <Icon className="size-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-muted">
            Tỷ giá quy đổi: <strong className="text-fg">1 USDT ≈ {cryptoRate.toLocaleString("vi-VN")} ₫</strong>
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {method === "EWALLET" && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {enabledEwallets.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setSelectedEwallet(w)}
                  className={`min-h-[42px] rounded-xl border px-3 text-xs font-bold transition ${
                    activeEwallet === w
                      ? "border-sky-400 bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/50"
                      : "border-border bg-canvas/70 text-fg/85 hover:border-sky-400/40"
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
          )}

          {method === "BANK" && (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {enabledBanks.map((bank) => (
                <button
                  key={bank.id}
                  type="button"
                  onClick={() => setSelectedBankId(bank.id)}
                  className={`min-h-[46px] rounded-xl border px-3 py-2 text-left text-xs transition ${
                    activeBank?.id === bank.id
                      ? "border-sky-400 bg-sky-500/15 text-sky-200 ring-1 ring-sky-400/50"
                      : "border-border bg-canvas/70 text-fg/85 hover:border-sky-400/40"
                  }`}
                >
                  <p className="font-bold">{bank.code}</p>
                  <p className="truncate text-[10px] text-muted">{bank.name}</p>
                </button>
              ))}
            </div>
          )}

          {method === "CRYPTO" && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {enabledCryptos.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setSelectedCryptoId(ch.id)}
                  className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
                    activeCrypto?.id === ch.id
                      ? "border-amber-400 bg-amber-500/15 text-amber-200 ring-1 ring-amber-400/50"
                      : "border-border bg-canvas/70 text-fg/85 hover:border-amber-400/40"
                  }`}
                >
                  <p className="font-bold">{ch.label}</p>
                  <p className="mt-0.5 text-[10px] text-muted">
                    Mạng: {ch.network} · Tối thiểu {(ch.minVnd ?? 50000).toLocaleString("vi-VN")} ₫
                    {ch.feePct ? ` · Phí ${ch.feePct}%` : " · Miễn phí"}
                  </p>
                </button>
              ))}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-fg">
                {method === "CRYPTO"
                  ? activeCrypto?.requiresUid && !activeCrypto?.requiresAddress
                    ? "Binance ID / Pay UID *"
                    : `Địa chỉ ví ${activeCrypto?.network ?? ""} / Binance UID *`
                  : method === "BANK"
                    ? `Số tài khoản ${activeBank?.code ?? ""} *`
                    : `Số điện thoại / Ví ${activeEwallet} *`}
              </label>
              <input
                type="text"
                required
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                placeholder={
                  method === "CRYPTO" ? "Ví USDT (TRC20/BEP20) hoặc Binance UID" : "Nhập số tài khoản nhận"
                }
                className="h-11 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
              />
            </div>

            {method === "CRYPTO" ? (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-fg">
                  Memo / Tag {activeCrypto?.requiresMemo ? "*" : "(nếu mạng yêu cầu)"}
                </label>
                <input
                  type="text"
                  required={Boolean(activeCrypto?.requiresMemo)}
                  value={memoTag}
                  onChange={(e) => setMemoTag(e.target.value)}
                  placeholder="Nhập Memo / Tag hoặc tên Binance"
                  className="h-11 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-fg">
                  Tên chủ tài khoản (không dấu) *
                </label>
                <input
                  type="text"
                  required
                  value={accountHolder}
                  onChange={(e) => setAccountHolder(e.target.value)}
                  placeholder="NGUYEN VAN A"
                  className="h-11 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
                />
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-fg">Số tiền muốn rút (VNĐ) *</label>
                <div className="flex items-center gap-1">
                  {[
                    { label: "50K", val: 50000 },
                    { label: "100K", val: 100000 },
                    { label: "Tối đa", val: earnings?.availableVnd ?? 0 },
                  ].map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => setPayoutAmount(String(Math.max(0, chip.val)))}
                      className="rounded-lg border border-border bg-chip px-2 py-0.5 text-[10px] font-bold text-fg transition hover:border-sky-400/50 hover:text-sky-300"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="text"
                inputMode="numeric"
                required
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value.replace(/\D/g, ""))}
                placeholder={String(effectiveMinVnd)}
                className="h-11 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
              />
              {method === "CRYPTO" && parsedVnd > 0 && activeCrypto && (
                <p className="mt-1 text-[11px] font-semibold text-amber-300">
                  Quy đổi dự kiến: ≈ {estimatedCrypto.toFixed(4)} {activeCrypto.coin} ({activeCrypto.network})
                </p>
              )}
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-fg">Ghi chú đối soát (tuỳ chọn)</label>
              <input
                type="text"
                maxLength={200}
                value={payoutNote}
                onChange={(e) => setPayoutNote(e.target.value)}
                placeholder="Ghi chú cho quản trị viên / kế toán..."
                className="h-11 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={payoutBusy || !payoutEnabled || !earnings?.payoutEligible}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-6 text-xs font-bold text-white shadow-sm shadow-blue-600/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Wallet className="size-4" />
              <span>
                {!payoutEnabled
                  ? "Tạm ngưng rút tiền"
                  : payoutBusy
                    ? "Đang gửi yêu cầu..."
                    : "Gửi lệnh rút tiền"}
              </span>
            </button>
          </div>
        </form>
      </section>

      <section className="overflow-hidden rounded-2xl border border-border bg-surface/80">
        <div className="border-b border-border px-5 py-3.5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">
            Lịch sử đối soát &amp; rút tiền ({payoutList.length})
          </h3>
        </div>
        {payoutList.length === 0 ? (
          <p className="p-6 text-center text-xs text-muted">Chưa có giao dịch rút tiền nào.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-canvas/60 text-[11px] uppercase text-muted">
                <tr>
                  <th className="px-4 py-3">Kỳ</th>
                  <th className="px-4 py-3">Kênh nhận</th>
                  <th className="px-4 py-3">Số tiền / Quy đổi</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Ghi chú / TxHash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {payoutList.map((entry) => {
                  const stMeta = PAYOUT_STATUS_META[entry.status] ?? {
                    label: entry.status,
                    cls: "border-border bg-canvas text-muted",
                  };
                  const desc = [
                    entry.walletProvider,
                    entry.accountNumber,
                    entry.network ? `(${entry.network})` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <tr key={String(entry.id)} className="hover:bg-canvas/40">
                      <td className="px-4 py-3 text-fg">{entry.period || "—"}</td>
                      <td className="px-4 py-3 text-fg">{desc || "—"}</td>
                      <td className="px-4 py-3">
                        <p className="font-bold text-fg">
                          {(entry.amountVnd ?? 0).toLocaleString("vi-VN")} ₫
                        </p>
                        {typeof entry.estimatedCrypto === "number" && entry.estimatedCrypto > 0 && (
                          <p className="text-[11px] text-amber-300">
                            ≈ {entry.estimatedCrypto.toFixed(4)} {entry.coinSymbol || "USDT"}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${stMeta.cls}`}>
                          {stMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {entry.txHash && (
                          <p className="font-mono text-[10px] text-emerald-300 break-all">
                            Tx: {entry.txHash}
                          </p>
                        )}
                        {entry.adminNote || entry.note || (!entry.txHash ? "—" : "")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
