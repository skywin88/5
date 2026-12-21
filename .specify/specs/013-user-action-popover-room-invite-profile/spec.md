# Feature Specification: Menu thao tac Avatar, Moi xem chung web chinh, Profile nen/banner & Reels Uploader

- **Spec ID:** `013-user-action-popover-room-invite-profile`
- **Status:** `Approved`
- **Related Paths:** `AvatarWithFrame.tsx`, `UserActionPopover.tsx`, `WatchRoomController.java`, `WatchRoomService.java`, `CommunityModels.java`, `MovieComments.tsx`, `CommunityHubClient.tsx`, `RoomChatPanel.tsx`, `ProfileView.tsx`, `u/[handle]/page.tsx`, `phim18/kenh/[handle]/page.tsx`, `phim18/clip-ngan/page.tsx`

## 1. Problem & Goal
- Bam vao avatar/ten nguoi dung khac chua mo menu nhanh (xem profile, ket ban, nhan tin, moi xem phim).
- Trang ho so chua hien thi hinh nen/banner ngay lap tuc (fetch client-side, `/ho-so` & `/phim18/tai-khoan` dang hop phang).
- Reels 18+ chua hien avatar + tick xac minh + link 1 click du truong hop thieu handle.

## 2. Functional Requirements
- `FR-1`: Component dung chung `<UserActionPopover />` boc vao `AvatarWithFrame`/ten nguoi dung o binh luan phim, cong dong, phong xem chung, danh sach ban be, cong dong 18+, watch 18+ va Reels 18+. Hien: Xem ho so, Ket ban / Huy, Nhan tin (dan `/ban-be?peer=...`), Moi xem chung.
- `FR-2`: Bo sung `authorUserId`, `authorHandle`, `avatarCrop` trong `CommunityModels.PublicCommentView` va `AdminCommunityService.HighlightCommentItem` de binh luan mo duoc profile & popover.
- `FR-3`: Bo sung `POST /api/v1/rooms/{roomId}/invite` tren web chinh (`WatchRoomController`) tao thong bao real-time; `WatchRoomLobbyClient` doc `?invite=<userId>` de mo modal tao/moi phong.
- `FR-4`: Prefetch SSR (`initialProfile`) tai `/u/[handle]` va `/phim18/kenh/[handle]`; them hero banner/wallpaper dau trang `/ho-so` va `/phim18/tai-khoan`; truyen `avatarCrop` dong bo; `AdultLeaderboardService.getChannel` uu tien `acc.resolvedAvatarUrl()` moi nhat.
- `FR-5`: Reels 18+ (`clip-ngan/page.tsx`) va `AdultWatchClient.tsx` hien `AvatarWithFrame` + ten + `@handle` + tick xac minh, bam 1 phat den `/phim18/kenh/${handle || uploaderUserId}`.

## 3. Security & Admin Control
- Kiem tra chan/block va auth khi gui loi moi xem chung hoac ket ban o backend; khong lo email/du lieu rieng tu trong `PublicCommentView`.

## 4. Acceptance Criteria
- [ ] Bam avatar nguoi khac mo popover nhanh 4 chuc nang (Esc / click ngoai tu dong).
- [ ] `/u/[handle]`, `/phim18/kenh/[handle]`, `/ho-so`, `/phim18/tai-khoan` hien banner/wallpaper/avatar ngay khi render.
- [ ] Reels 18+ bam 1 click vao uploader profile hoat dong ca khi thieu handle.
- [ ] Backend tests + Frontend `tsc` / `eslint` / `build` pass.
