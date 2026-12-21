import Link from "next/link";

import { TvQrLoginBox } from "@/components/tv/TvQrLoginBox";

export const metadata = {
  title: "Đăng nhập Smart TV",
  robots: { index: false, follow: false },
};

export default function TvPairPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-[#09090d] px-4 py-10">
      <TvQrLoginBox redirectTo="/phimhay" />
      <Link
        href="/login"
        data-tv-focus="true"
        className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-2 text-xs font-semibold text-zinc-300 hover:text-white"
      >
        Hoặc đăng nhập bằng email/mật khẩu
      </Link>
    </div>
  );
}
