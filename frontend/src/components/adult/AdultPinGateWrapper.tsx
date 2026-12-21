"use client";

import { KeyRound, Lock, ShieldCheck, Unlock } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";

import {
  AdultApiError,
  disableAdultPin,
  getAdultPinStatus,
  setupAdultPin,
  verifyAdultPin,
} from "@/lib/adult-api";
import type { AdultPinStatus } from "@/lib/adult-types";

const PIN_RE = /^\d{4,6}$/;

export function AdultPinGateWrapper({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AdultPinStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [pinInput, setPinInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [newPin, setNewPin] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const s = await getAdultPinStatus();
        if (!cancelled) setStatus(s);
      } catch {
        // Neu backend chua bat PIN API, cho phep xem danh sach rieng tu binh thuong.
        if (!cancelled) setStatus({ hasPin: false, unlocked: true });
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleUnlock = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (busy) return;
      if (!PIN_RE.test(pinInput.trim())) {
        setError("Mã PIN phải gồm từ 4 đến 6 chữ số.");
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const res = await verifyAdultPin(pinInput.trim());
        setStatus(res);
        setPinInput("");
      } catch (err) {
        setError(err instanceof AdultApiError ? err.message : "Mã PIN không chính xác.");
      } finally {
        setBusy(false);
      }
    },
    [busy, pinInput],
  );

  const handleSetupPin = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (busy) return;
      if (!PIN_RE.test(newPin.trim())) {
        setError("Mã PIN mới phải gồm 4 đến 6 chữ số.");
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const res = await setupAdultPin(newPin.trim());
        setStatus(res);
        setNewPin("");
        setSetupOpen(false);
        setToast("Đã kích hoạt khóa PIN bảo vệ Lịch sử & Đã lưu 18+.");
      } catch (err) {
        setError(err instanceof AdultApiError ? err.message : "Không thể thiết lập mã PIN.");
      } finally {
        setBusy(false);
      }
    },
    [busy, newPin],
  );

  const handleDisablePin = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (busy) return;
      if (!PIN_RE.test(newPin.trim())) {
        setError("Vui lòng nhập mã PIN hiện tại (4–6 chữ số) để tắt khóa.");
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const res = await disableAdultPin(newPin.trim());
        setStatus(res);
        setNewPin("");
        setSetupOpen(false);
        setToast("Đã tắt khóa PIN bảo vệ.");
      } catch (err) {
        setError(err instanceof AdultApiError ? err.message : "Mã PIN xác nhận không đúng.");
      } finally {
        setBusy(false);
      }
    },
    [busy, newPin],
  );

  if (loading) {
    return <div className="mx-auto max-w-5xl h-48 animate-pulse rounded-2xl bg-zinc-900" />;
  }

  if (status?.hasPin && !status.unlocked) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-zinc-800 bg-zinc-900/90 p-6 text-center shadow-2xl">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl border border-rose-500/40 bg-rose-500/15 text-rose-400">
          <Lock className="size-6" />
        </span>
        <h2 className="mt-4 text-lg font-extrabold text-white">Khu vực được bảo vệ bằng mã PIN</h2>
        <p className="mt-1 text-xs text-zinc-400">
          Nhập mã PIN 4–6 chữ số của bạn để mở khóa Lịch sử xem &amp; Video đã lưu 18+.
        </p>

        <form onSubmit={handleUnlock} className="mt-5 space-y-3">
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ""))}
            placeholder="••••"
            className="h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-center font-mono text-lg tracking-[0.5em] text-white outline-none focus:border-rose-500"
          />
          {error && <p className="text-xs text-rose-300">{error}</p>}
          <button
            type="submit"
            disabled={busy || pinInput.length < 4}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-rose-600 text-xs font-bold text-white transition hover:bg-rose-500 disabled:opacity-50"
          >
            <Unlock className="size-4" />
            <span>{busy ? "Đang kiểm tra..." : "Mở khóa"}</span>
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/70 px-4 py-2.5">
        <div className="flex items-center gap-2 text-xs text-zinc-300">
          <ShieldCheck className="size-4 text-emerald-400" />
          <span>
            {status?.hasPin
              ? "Đang bật khóa PIN riêng tư (4–6 số)"
              : "Danh sách tách biệt hoàn toàn khỏi lịch sử xem phim phổ thông"}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setError(null);
            setSetupOpen((prev) => !prev);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800"
        >
          <KeyRound className="size-3.5 text-rose-400" />
          <span>{status?.hasPin ? "Quản lý mã PIN" : "Đặt mã PIN khóa"}</span>
        </button>
      </div>

      {toast && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-200">
          {toast}
        </div>
      )}

      {setupOpen && (
        <form
          onSubmit={status?.hasPin ? handleDisablePin : handleSetupPin}
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-zinc-800 bg-zinc-900/90 p-4"
        >
          <input
            type="password"
            inputMode="numeric"
            maxLength={6}
            value={newPin}
            onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ""))}
            placeholder={status?.hasPin ? "Nhập PIN hiện tại để tắt" : "Nhập PIN mới (4–6 số)"}
            className="h-9 w-56 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-xs text-white outline-none focus:border-rose-500"
          />
          <button
            type="submit"
            disabled={busy}
            className="h-9 rounded-xl bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
          >
            {status?.hasPin ? "Tắt khóa PIN" : "Lưu mã PIN"}
          </button>
          {error && <p className="w-full text-xs text-rose-300">{error}</p>}
        </form>
      )}

      {children}
    </div>
  );
}
