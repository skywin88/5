import { SocialFriendsWorkspace } from "@/components/social/SocialFriendsWorkspace";

export const metadata = {
  title: "Bạn bè & Tin nhắn",
  description: "Quản lý bạn bè, lời mời kết bạn, danh sách chặn và nhắn tin trực tiếp.",
};

export default function FriendsPage() {
  return <SocialFriendsWorkspace variant="site" />;
}
