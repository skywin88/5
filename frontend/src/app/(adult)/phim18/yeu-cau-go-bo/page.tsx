"use client";

import { CheckCircle2, FileWarning, Send } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import {
  AdultApiError,
  fetchTurnstileSiteConfig,
  submitPublicTakedownRequest,
} from "@/lib/adult-api";

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      theme?: "dark" | "light" | "auto";
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
    },
  ) => string;
  reset?: (widgetId?: string) => void;
  remove?: (widgetId?: string) => void;
}

function getTurnstile(): TurnstileApi | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as unknown as { turnstile?: TurnstileApi }).turnstile;
}

const REASON_OPTIONS = [
  "Vi phạm bản quyền (DMCA)",
  "Nội dung phát tán không đồng thuận / Quay lén (NCII)",
  "Nghi vấn người xuất hiện chưa đủ 18 tuổi",
  "Deepfake khuôn mặt trái phép",
  "Vi phạm quy định pháp luật khác",
] as const;

export default function AdultTakedownRequestPage() {
  const [contactEmail, setContactEmail] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [reason, setReason] = useState<string>(REASON_OPTIONS[0]);
  const [proofText, setProofText] = useState("");

  const [turnstileEnabled, setTurnstileEnabled] = useState(false);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const turnstileBoxRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetchTurnstileSiteConfig().then((cfg) => {
      if (cancelled) return;
      setTurnstileEnabled(cfg.turnstileEnabled && Boolean(cfg.turnstileSiteKey));
      setTurnstileSiteKey(cfg.turnstileSiteKey);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!turnstileEnabled || !turnstileSiteKey || !turnstileBoxRef.current) return;
    let cancelled = false;

    const renderWidget = () => {
      const api = getTurnstile();
      if (cancelled || !turnstileBoxRef.current || !api) return;
      if (widgetIdRef.current) return;
      widgetIdRef.current = api.render(turnstileBoxRef.current, {
        sitekey: turnstileSiteKey,
        theme: "dark",
        callback: (token) => setTurnstileToken(token),
        "expired-callback": () => setTurnstileToken(""),
      });
    };

    if (getTurnstile()) {
      renderWidget();
    } else {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[data-turnstile-script="true"]',
      );
      if (existing) {
        existing.addEventListener("load", renderWidget, { once: true });
      } else {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.dataset.turnstileScript = "true";
        script.onload = renderWidget;
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      const api = getTurnstile();
      if (widgetIdRef.current && api?.remove) {
        api.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [turnstileEnabled, turnstileSiteKey]);

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (submitting) return;
      setErrorMsg(null);

      if (!contactEmail.trim() || !targetUrl.trim() || !proofText.trim()) {
        setErrorMsg(
          "Vui lòng điền đầy đủ Email liên hệ, Đường dẫn nội dung và Bằng chứng / Mô tả.",
        );
        return;
      }
      if (turnstileEnabled && !turnstileToken) {
        setErrorMsg("Vui lòng hoàn tất xác minh bảo mật Turnstile.");
        return;
      }

      setSubmitting(true);
      try {
        const res = await submitPublicTakedownRequest({
          contactEmail: contactEmail.trim(),
          targetUrl: targetUrl.trim(),
          reason,
          proofText: proofText.trim(),
          ...(turnstileToken ? { turnstileToken } : {}),
        });
        setCreatedId(String(res?.id ?? "TK-NEW"));
      } catch (err) {
        setErrorMsg(
          err instanceof AdultApiError
            ? err.message
            : "Không gửi được yêu cầu gỡ bỏ. Vui lòng thử lại.",
        );
        const api = getTurnstile();
        if (widgetIdRef.current && api?.reset) {
          api.reset(widgetIdRef.current);
          setTurnstileToken("");
        }
      } finally {
        setSubmitting(false);
      }
    },
    [contactEmail, proofText, reason, submitting, targetUrl, turnstileEnabled, turnstileToken],
  );

  if (createdId) {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border border-emerald-500/30 bg-zinc-900/80 p-6 text-center sm:p-8">
        <div className="mx-auto grid size-12 place-items-center rounded-2xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300">
          <CheckCircle2 className="size-6" />
        </div>
        <h1 className="mt-4 text-lg font-extrabold text-white">
          Đã tiếp nhận yêu cầu gỡ bỏ #{createdId}
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-zinc-300">
          Đội ngũ Tuân thủ & An toàn sẽ xử lý ưu tiên trong thời gian sớm nhất và phản hồi về{" "}
          <strong>{contactEmail}</strong>. Nếu đây là sự cố khẩn cấp, vui lòng liên hệ thêm qua{" "}
          <Link href="/phim18/lien-he" className="text-rose-400 underline">
            kênh Signal trực tiếp
          </Link>
          .
        </p>
        <button
          type="button"
          onClick={() => {
            setCreatedId(null);
            setTargetUrl("");
            setProofText("");
          }}
          className="mt-6 inline-flex h-10 items-center rounded-xl border border-zinc-700 bg-zinc-950 px-5 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
        >
          Gửi yêu cầu khác
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="rounded-3xl border border-zinc-800 bg-zinc-900/75 p-6">
        <div className="inline-flex items-center gap-2 rounded-full border border-rose-500/40 bg-rose-500/15 px-3 py-1 text-xs font-bold text-rose-300">
          <FileWarning className="size-4" />
          <span>Takedown & DMCA</span>
        </div>
        <h1 className="mt-3 text-xl font-extrabold text-white sm:text-2xl">
          Yêu cầu gỡ bỏ nội dung (DMCA / NCII / Khẩn cấp)
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
          Nếu bạn phát hiện nội dung xâm phạm bản quyền, hình ảnh cá nhân không đồng thuận hoặc vi
          phạm an toàn nghiêm trọng, hãy gửi biểu mẫu dưới đây để đội ngũ kiểm duyệt xử lý ngay.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-3xl border border-zinc-800 bg-zinc-900/75 p-6"
      >
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
            Email liên hệ *
          </label>
          <input
            type="email"
            required
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
            placeholder="ten@congty.com"
            className="h-10 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-xs text-white outline-none focus:border-rose-500"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
            URL nội dung cần gỡ *
          </label>
          <input
            type="url"
            required
            value={targetUrl}
            onChange={(e) => setTargetUrl(e.target.value)}
            placeholder="https://.../phim18/..."
            className="h-10 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-xs text-white outline-none focus:border-rose-500"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-zinc-300">Lý do yêu cầu *</label>
          <select
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="h-10 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-xs text-white outline-none focus:border-rose-500"
          >
            {REASON_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
            Mô tả & Bằng chứng xác thực *
          </label>
          <textarea
            rows={5}
            required
            value={proofText}
            onChange={(e) => setProofText(e.target.value)}
            placeholder="Cung cấp link gốc chứng minh bản quyền, thời điểm xuất hiện vi phạm hoặc thông tin bổ sung..."
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-xs text-white outline-none focus:border-rose-500"
          />
        </div>

        {turnstileEnabled && <div ref={turnstileBoxRef} className="pt-1" />}

        {errorMsg && (
          <p
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
          >
            {errorMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 text-xs font-bold text-white transition hover:bg-rose-500 disabled:opacity-50"
        >
          <Send className="size-4" />
          <span>{submitting ? "Đang gửi yêu cầu..." : "Gửi yêu cầu gỡ bỏ"}</span>
        </button>
      </form>
    </div>
  );
}
