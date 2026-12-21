import type { Metadata } from "next";

import { AdminRoot } from "@/components/admin/shell/AdminRoot";

export const metadata: Metadata = {
  title: {
    absolute: "Quản trị hệ thống | VuaPhim",
  },
  description:
    "Trung tâm điều hành VuaPhim: tổng quan hệ thống, quản lý người dùng, RBAC, quảng cáo, kho phim và bảo mật.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminPage() {
  return <AdminRoot />;
}
