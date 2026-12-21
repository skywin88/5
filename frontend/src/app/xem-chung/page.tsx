import { cookies } from "next/headers";

import { MemberOnlyGate } from "@/components/auth/MemberOnlyGate";
import { WatchRoomLobbyClient } from "@/components/room/WatchRoomLobbyClient";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Xem chung",
  description: "Tạo phòng xem chung có mật khẩu và đồng bộ phát phim cùng bạn bè.",
};

export default async function WatchTogetherLobbyPage() {
  const cookieStore = await cookies();
  const session = await verifyViewerCookie(cookieStore.get(VIEWER_COOKIE_NAME)?.value);
  if (session?.mode !== "user") {
    return (
      <MemberOnlyGate
        title="Tài khoản Khách không sử dụng được dịch vụ Xem chung"
        description="Bạn phải đăng ký hoặc đăng nhập tài khoản thành viên mới tạo và tham gia phòng Xem chung được. Bấm Đăng xuất để chuyển sang trang đăng ký / đăng nhập."
        nextPath="/xem-chung"
      />
    );
  }

  return <WatchRoomLobbyClient />;
}
