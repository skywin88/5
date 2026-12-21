import type { ReactNode } from "react";

import "@/components/admin/shared/admin-lucian.css";

/**
 * Khung bo cuc rieng cho khu vuc Quan tri (/mralex/no1/superadmin): khong dinh Sidebar cong khai,
 * giu nen --canvas va ton trong class dark/light tren <html>.
 */
export default function AdminRouteGroupLayout({ children }: { children: ReactNode }) {
  return <div className="ux min-h-screen bg-canvas text-fg antialiased">{children}</div>;
}
