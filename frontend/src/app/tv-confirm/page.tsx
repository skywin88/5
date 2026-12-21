"use client";

import { CheckCircle2, ShieldCheck, Tv } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";

export default function TvConfirmPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#09090d] text-xs text-zinc-400">
          Đang tải trang xác nhận TV...
        </div>
      }
    >
      <TvConfirmInner />
    </Suspense>
  );
}

function TvConfirmInner() {
  const searchParams = useSearchParams();
  const code = searchParams.get("code")?.trim() ?? "";

  const [status, setStatus] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function handleConfirm() {
    if (!code) return;
    setStatus("busy");
    setMessage(null);
    try {
      const res = await fetch("/api/auth/tv-qr", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "confirm", code }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
      } | null;
      if (!res.ok || !json?.success) {
        setStatus("error");
        setMessage(json?.message ?? "Không thể xác nhận mã TV (mã có thể đã hết hạn).");
        return;
      }
      setStatus("done");
      setMessage("TV của bạn đã đăng nhập thành công. Có thể đóng trang này.");
    } catch {
      setStatus("error");
      setMessage("Lỗi mạng khi xác nhận đăng nhập TV.");
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#09090d] px-4 py-10">
      <div className="w-full max-w-md space-y-5 rounded-3xl border border-zinc-800 bg-zinc-900/90 p-6 text-center shadow-2xl">
        <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-sky-500/15 text-sky-400">
          <Tv className="size-6" />
        </div>
        <h1 className="text-lg font-extrabold text-white">Xác nhận đăng nhập trên Smart TV</h1>
        {code ? (
          <p className="text-xs text-zinc-300">
            Mã TV cần phê duyệt:{" "}
            <span className="font-mono text-base font-black text-amber-300">{code}</span>
          </p>
        ) : (
          <p className="text-xs text-rose-300">Liên kết thiếu mã ghép nối (?code=...).</p>
        )}

        {message && (
          <div
            className={`rounded-2xl border px-4 py-3 text-xs ${
              status === "done"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-rose-500/40 bg-rose-500/10 text-rose-200"
            }`}
          >
            {message}
          </div>
        )}

        {status === "done" ? (
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300">
            <CheckCircle2 className="size-4" />
            <span>Hoàn tất ghép nối thiết bị</span>
          </div>
        ) : (
          <button
            type="button"
            disabled={!code || status === "busy"}
            onClick={() => void handleConfirm()}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-2xl bg-sky-600 text-sm font-bold text-white transition hover:bg-sky-500 disabled:opacity-45"
          >
            <ShieldCheck className="size-4" />
            <span>{status === "busy" ? "Đang xác nhận..." : "Cho phép TV này đăng nhập"}</span>
          </button>
        )}

        <div>
          <Link href="/phimhay" className="text-xs font-semibold text-zinc-400 hover:text-white">
            Quay về trang chủ
          </Link>
        </div>
      </div>
    </div>
  );
}
