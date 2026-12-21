import Link from "next/link";

import { GuestLogoutButton } from "@/components/auth/GuestLogoutButton";
import { UserIcon } from "@/components/ui/icons";

/**
 * Man hinh khoa obsidian-gold cho cac tinh nang chi danh cho Thanh vien da dang nhap.
 */
export function MemberOnlyGate({
  title,
  description,
  nextPath,
}: {
  title: string;
  description: string;
  nextPath: string;
}) {
  return (
    <div className="relative flex min-h-[72vh] items-center justify-center px-4 py-14 sm:px-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,rgba(201,164,92,0.14),transparent_60%)]"
      />
      <div className="relative z-10 w-full max-w-lg rounded-2xl border border-brand/30 bg-surface/90 p-7 text-center shadow-[0_24px_70px_-24px_rgba(0,0,0,0.85)] backdrop-blur-xl sm:p-10">
        <div className="mx-auto mb-5 grid size-14 place-items-center rounded-2xl border border-brand/35 bg-brand/15 text-brand shadow-lg shadow-brand/15">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="size-7"
          >
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/30 bg-brand/10 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.16em] text-brand">
          <UserIcon width={14} height={14} />
          <span>Giới hạn Tài khoản Khách</span>
        </span>

        <h1 className="mt-4 text-xl font-extrabold leading-snug tracking-tight text-fg sm:text-2xl">
          {title}
        </h1>

        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
          {description}
        </p>

        <div className="mt-7 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <GuestLogoutButton
            nextPath={nextPath}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-brand px-7 text-sm font-extrabold text-brand-fg shadow-lg shadow-brand/25 transition hover:brightness-110 disabled:opacity-60 sm:w-auto"
          />
          <Link
            href="/phimhay"
            className="inline-flex h-11 w-full items-center justify-center rounded-full border border-border bg-chip px-6 text-sm font-semibold text-fg transition hover:border-brand/50 hover:bg-chip-hover sm:w-auto"
          >
            Quay lại Kho phim
          </Link>
        </div>
      </div>
    </div>
  );
}
