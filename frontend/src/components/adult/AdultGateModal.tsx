"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState, type FormEvent } from "react";

import { sanitizeNeutralExitUrl } from "@/lib/adult-gate";

export interface AdultGateModalProps {
  needsDob: boolean;
  neutralExitUrl: string;
  rtaLabel?: string;
  onVerified?: () => void;
}

export function AdultGateModal({
  needsDob,
  neutralExitUrl,
  onVerified,
}: AdultGateModalProps) {
  const router = useRouter();
  const safeExitUrl = useMemo(() => sanitizeNeutralExitUrl(neutralExitUrl), [neutralExitUrl]);
  const maxDobDate = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const [dob, setDob] = useState("");
  const [selfDeclaredAdult, setSelfDeclaredAdult] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleExit = useCallback(() => {
    window.location.replace(safeExitUrl);
  }, [safeExitUrl]);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (submitting) return;

      if (needsDob && !dob.trim()) {
        setErrorMsg("Vui lòng nhập ngày sinh để xác minh bạn đã đủ 18 tuổi.");
        return;
      }
      if (!selfDeclaredAdult) {
        setErrorMsg("Vui lòng đánh dấu xác nhận bạn đã đủ 18 tuổi.");
        return;
      }

      setErrorMsg(null);
      setSubmitting(true);

      try {
        const res = await fetch("/api/adult/gate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...(needsDob ? { dob: dob.trim() } : {}),
            selfDeclaredAdult: true,
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          message?: string;
          data?: { gateValid?: boolean };
        } | null;

        if (!res.ok || !json?.data?.gateValid) {
          setSubmitting(false);
          setErrorMsg(json?.message ?? "Không đủ điều kiện truy cập khu vực 18+.");
          return;
        }

        onVerified?.();
        router.refresh();
      } catch {
        setSubmitting(false);
        setErrorMsg("Không kết nối được tới máy chủ xác minh. Vui lòng thử lại.");
      }
    },
    [dob, needsDob, onVerified, router, selfDeclaredAdult, submitting],
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="adult-gate-title"
      className="fixed inset-0 z-50 flex min-h-screen items-center justify-center bg-zinc-950/95 p-4 text-zinc-100 backdrop-blur-2xl"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(225,29,72,0.16),transparent_55%)]"
      />

      <div className="relative z-10 w-full max-w-md rounded-3xl border border-zinc-800 bg-zinc-900/95 p-6 shadow-[0_30px_90px_rgba(0,0,0,0.85)] sm:p-8">
        <div className="mb-5 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 rounded-full border border-rose-500/45 bg-rose-500/15 px-3 py-1 text-xs font-black tracking-wider text-rose-300">
            18+ NGƯỜI LỚN
          </span>
        </div>

        <h1 id="adult-gate-title" className="text-xl font-extrabold tracking-tight text-white">
          Cảnh báo nội dung 18+
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-zinc-300">
          Khu vực này chứa nội dung chỉ dành cho người trưởng thành từ 18 tuổi trở lên. Nếu bạn chưa đủ
          tuổi hoặc không muốn xem, vui lòng thoát ngay.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {needsDob && (
            <div>
              <label
                htmlFor="adult-gate-dob"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-zinc-300"
              >
                Ngày sinh của bạn
              </label>
              <input
                id="adult-gate-dob"
                type="date"
                required
                max={maxDobDate}
                value={dob}
                onChange={(e) => {
                  setDob(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                className="h-11 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 text-sm text-zinc-100 outline-none transition focus:border-rose-500 focus:ring-2 focus:ring-rose-500/30"
              />
            </div>
          )}

          <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/75 p-3.5 text-xs leading-relaxed text-zinc-300 transition hover:border-zinc-700">
            <input
              type="checkbox"
              checked={selfDeclaredAdult}
              onChange={(e) => {
                setSelfDeclaredAdult(e.target.checked);
                if (errorMsg) setErrorMsg(null);
              }}
              className="mt-0.5 size-4 shrink-0 rounded border-zinc-600 bg-zinc-900 accent-rose-600"
            />
            <span>
              Tôi xác nhận mình đã đủ 18 tuổi trở lên, tự nguyện truy cập và tự chịu trách nhiệm theo
              quy định pháp luật tại nơi cư trú.
            </span>
          </label>

          {errorMsg && (
            <p
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-300"
            >
              {errorMsg}
            </p>
          )}

          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="submit"
              disabled={submitting || !selfDeclaredAdult || (needsDob && !dob.trim())}
              className="flex h-11 w-full items-center justify-center rounded-xl bg-rose-600 px-4 text-sm font-bold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? "Đang xác minh..." : "Tôi đủ 18 tuổi — vào"}
            </button>

            <button
              type="button"
              onClick={handleExit}
              className="flex h-11 w-full items-center justify-center rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-sm font-semibold text-zinc-200 transition hover:bg-zinc-800"
            >
              Chưa đủ — thoát
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
