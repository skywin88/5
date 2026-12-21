"use client";

import { CheckCircle2, RefreshCw, Tv } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { buildQrMatrix } from "@/lib/qr-svg";

interface TvQrSessionState {
  code: string;
  secretVerifier: string;
  confirmPath: string;
  ttlSeconds: number;
}

const noopSubscribe = () => () => undefined;

export function TvQrLoginBox({ redirectTo = "/phimhay" }: { redirectTo?: string }) {
  const router = useRouter();
  const { refreshSession } = useViewerSession();

  const [session, setSession] = useState<TvQrSessionState | null>(null);
  const [status, setStatus] = useState<"loading" | "pending" | "approved" | "expired" | "error">(
    "loading",
  );
  const [secondsLeft, setSecondsLeft] = useState(180);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const origin = useSyncExternalStore(
    noopSubscribe,
    () => (typeof window !== "undefined" ? window.location.origin : ""),
    () => "",
  );

  const fetchNewSession = useCallback(async () => {
    const res = await fetch("/api/auth/tv-qr", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "create" }),
    });
    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      message?: string;
      data?: TvQrSessionState;
    } | null;
    return { ok: res.ok, json };
  }, []);

  const createSession = useCallback(async () => {
    setStatus("loading");
    setErrorMsg(null);
    try {
      const { ok, json } = await fetchNewSession();
      if (!ok || !json?.success || !json?.data) {
        setStatus("error");
        setErrorMsg(json?.message ?? "Không thể khởi tạo mã QR TV.");
        return;
      }
      setSession(json.data);
      setSecondsLeft(json.data.ttlSeconds || 180);
      setStatus("pending");
    } catch {
      setStatus("error");
      setErrorMsg("Mất kết nối tới máy chủ khi tạo mã QR TV.");
    }
  }, [fetchNewSession]);

  useEffect(() => {
    let cancelled = false;
    fetchNewSession()
      .then(({ ok, json }) => {
        if (cancelled) return;
        if (!ok || !json?.success || !json?.data) {
          setStatus("error");
          setErrorMsg(json?.message ?? "Không thể khởi tạo mã QR TV.");
          return;
        }
        setSession(json.data);
        setSecondsLeft(json.data.ttlSeconds || 180);
        setStatus("pending");
      })
      .catch(() => {
        if (cancelled) return;
        setStatus("error");
        setErrorMsg("Mất kết nối tới máy chủ khi tạo mã QR TV.");
      });
    return () => {
      cancelled = true;
    };
  }, [fetchNewSession]);

  useEffect(() => {
    if (status !== "pending") return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setStatus("expired");
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  useEffect(() => {
    if (status !== "pending" || !session) return;
    let active = true;

    const poll = async () => {
      try {
        const res = await fetch(
          `/api/auth/tv-qr?code=${encodeURIComponent(session.code)}&verifier=${encodeURIComponent(session.secretVerifier)}`,
          { cache: "no-store" },
        );
        const json = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: { status?: "pending" | "approved" | "expired" };
        } | null;
        if (!active || !res.ok || !json?.data) return;

        if (json.data.status === "approved") {
          setStatus("approved");
          await refreshSession();
          window.setTimeout(() => {
            router.replace(redirectTo);
          }, 900);
        } else if (json.data.status === "expired") {
          setStatus("expired");
        }
      } catch {
        // Bo qua loi mang tam thoi va thu lai o chu ky ke tiep.
      }
    };

    const interval = window.setInterval(() => {
      void poll();
    }, 2500);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [status, session, refreshSession, router, redirectTo]);

  const confirmUrl = useMemo(() => {
    if (!session) return "";
    const path = session.confirmPath || `/tv-confirm?code=${encodeURIComponent(session.code)}`;
    return origin ? `${origin}${path}` : path;
  }, [session, origin]);

  const qrData = useMemo(() => (confirmUrl ? buildQrMatrix(confirmUrl) : null), [confirmUrl]);

  return (
    <div className="mx-auto w-full max-w-xl rounded-3xl border border-zinc-800 bg-zinc-900/85 p-6 text-center shadow-2xl sm:p-8">
      <div className="mx-auto mb-3 grid size-12 place-items-center rounded-2xl bg-sky-500/15 text-sky-400">
        <Tv className="size-6" />
      </div>
      <h1 className="text-xl font-extrabold text-white sm:text-2xl">
        Đăng nhập Smart TV bằng mã QR
      </h1>
      <p className="mt-2 text-xs leading-relaxed text-zinc-400 sm:text-sm">
        Quét mã bên dưới bằng điện thoại đã đăng nhập VuaPhim — không cần nhập mật khẩu bằng điều khiển TV.
      </p>

      <div className="mt-6 flex flex-col items-center gap-4">
        {status === "approved" ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-6 py-8 text-emerald-300">
            <CheckCircle2 className="size-10" />
            <p className="text-sm font-bold">Đã ghép nối TV thành công! Đang chuyển trang...</p>
          </div>
        ) : qrData && status === "pending" ? (
          <div className="rounded-3xl bg-white p-4 shadow-xl">
            <svg
              viewBox={`0 0 ${qrData.size} ${qrData.size}`}
              className="size-52 sm:size-60"
              role="img"
              aria-label={`Mã QR đăng nhập TV ${session?.code ?? ""}`}
            >
              <rect width={qrData.size} height={qrData.size} fill="#ffffff" />
              <path d={qrData.svgPath} fill="#09090b" />
            </svg>
          </div>
        ) : (
          <div className="flex size-56 flex-col items-center justify-center rounded-3xl border border-dashed border-zinc-700 bg-zinc-950 p-4 text-xs text-zinc-400">
            {status === "loading"
              ? "Đang tạo mã ghép nối..."
              : errorMsg || "Mã QR đã hết hạn. Vui lòng tạo lại mã mới."}
          </div>
        )}

        {session && (
          <div className="space-y-1">
            <p className="text-xs text-zinc-400">
              Mã ghép nối:{" "}
              <span className="font-mono text-base font-black tracking-widest text-amber-300">
                {session.code}
              </span>
            </p>
            {status === "pending" && (
              <p className="text-[11px] text-zinc-500">Hết hạn sau {secondsLeft}s</p>
            )}
          </div>
        )}

        <button
          type="button"
          data-tv-focus="true"
          onClick={() => void createSession()}
          className="inline-flex h-11 items-center gap-2 rounded-2xl border border-zinc-700 bg-zinc-950 px-5 text-xs font-bold text-white transition hover:border-sky-500 hover:bg-zinc-800"
        >
          <RefreshCw className="size-4" />
          <span>Tạo mã QR mới</span>
        </button>
      </div>
    </div>
  );
}
