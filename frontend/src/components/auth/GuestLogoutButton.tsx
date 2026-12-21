"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { UserIcon } from "@/components/ui/icons";

/**
 * Xoa phien Khach hien tai roi dua nguoi dung toi /login de tu dang ky / dang nhap thanh vien.
 */
export function GuestLogoutButton({
  nextPath,
  label = "Đăng xuất",
  className = "inline-flex h-10 items-center justify-center gap-2 rounded-full bg-brand px-5 text-xs font-extrabold text-brand-fg shadow-lg shadow-brand/25 transition hover:brightness-110 disabled:opacity-60 sm:text-sm",
}: {
  nextPath: string;
  label?: string;
  className?: string;
}) {
  const router = useRouter();
  const { refreshSession } = useViewerSession();
  const [busy, setBusy] = useState(false);

  async function handleLogout() {
    if (busy) return;
    setBusy(true);
    try {
      await fetch("/api/auth/session", { method: "DELETE", cache: "no-store" });
      await refreshSession();
    } catch {
      // Van dieu huong sang /login neu yeu cau xoa cookie gap loi mang tam thoi.
    }
    const target = `/login?next=${encodeURIComponent(nextPath || "/phimhay")}`;
    router.replace(target);
    router.refresh();
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void handleLogout()}
      className={className}
    >
      <UserIcon width={17} height={17} />
      <span>{busy ? "Đang đăng xuất..." : label}</span>
    </button>
  );
}
