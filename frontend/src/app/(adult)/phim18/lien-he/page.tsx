"use client";

import { ExternalLink, FileWarning, MessageCircle, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { SignalContact } from "@/components/shared/SignalContact";
import { AdultApiError, getPublicAdultContact } from "@/lib/adult-api";
import type { AdultContactInfo } from "@/lib/adult-types";

export default function AdultContactPage() {
  const [contact, setContact] = useState<AdultContactInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const data = await getPublicAdultContact();
        if (!cancelled) {
          setContact(data);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof AdultApiError
              ? err.message
              : "Không tải được thông tin kênh liên hệ 18+.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <section className="rounded-3xl border border-zinc-800 bg-zinc-900/75 p-6 sm:p-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/40 bg-sky-500/15 px-3 py-1 text-xs font-bold text-sky-300">
          <MessageCircle className="size-4" />
          <span>Liên hệ Bảo mật & Tuân thủ</span>
        </div>
        <h1 className="mt-3 text-xl font-extrabold text-white sm:text-2xl">
          Kênh liên hệ quản trị viên khu vực 18+
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-zinc-300 sm:text-sm">
          Để bảo vệ danh tính người dùng và xử lý nhanh các báo cáo nhạy cảm, hỗ trợ khẩn cấp được
          tiếp nhận qua kênh mã hoá Signal và biểu mẫu gỡ bỏ chuyên dụng.
        </p>
      </section>

      {loading ? (
        <div className="h-52 animate-pulse rounded-2xl bg-zinc-900" />
      ) : error ? (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-5 text-xs text-rose-200">
          {error}
        </div>
      ) : (
        <section className="grid gap-5 rounded-3xl border border-zinc-800 bg-zinc-900/75 p-6 sm:grid-cols-[1fr_220px]">
          <div className="space-y-4">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Kênh Signal chính thức
              </p>
              <h2 className="mt-1 text-base font-bold text-white">
                {contact?.signalHandle || "RapPhim Safety Signal"}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-zinc-300">
                {contact?.notice ||
                  "Nhắn tin trực tiếp qua Signal để báo cáo nội dung khẩn cấp, xác minh danh tính hoặc khiếu nại bản quyền."}
              </p>
              {contact?.responseSla && (
                <p className="mt-1 text-xs text-emerald-300">
                  Thời gian phản hồi dự kiến: {contact.responseSla}
                </p>
              )}
              {contact?.email && (
                <p className="mt-1 text-xs text-zinc-400">Email tuân thủ: {contact.email}</p>
              )}
            </div>

            <div className="flex flex-wrap gap-3">
              {contact?.signalUrl ? (
                <a
                  href={contact.signalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-sky-600 px-5 text-xs font-bold text-white transition hover:bg-sky-500"
                >
                  <MessageCircle className="size-4" />
                  <span>Mở kênh Signal</span>
                  <ExternalLink className="size-3.5" />
                </a>
              ) : (
                <span className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-xs text-zinc-400">
                  Kênh Signal chưa được cấu hình
                </span>
              )}

              <Link
                href="/phim18/yeu-cau-go-bo"
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800"
              >
                <FileWarning className="size-4 text-rose-400" />
                <span>Biểu mẫu gỡ bỏ DMCA</span>
              </Link>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-700 bg-zinc-950/80 p-4 text-center">
            <SignalContact
              variant="card"
              showBadge={false}
              showQr={contact?.qrEnabled !== false}
              signalUrl={contact?.signalUrl}
              qrImageUrl={contact?.qrImageUrl}
              handleLabel={contact?.signalHandle}
            />
            {contact?.qrEnabled !== false && (
              <p className="mt-2 flex items-center gap-1 text-[11px] text-zinc-400">
                <ShieldCheck className="size-3.5 text-emerald-400" />
                <span>Quét mã bằng ứng dụng Signal</span>
              </p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
