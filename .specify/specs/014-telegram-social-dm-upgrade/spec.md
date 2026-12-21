# Feature Specification: Nang cap Tin nhan & Cong dong theo trai nghiem Telegram

- **Spec ID:** `014-telegram-social-dm-upgrade`
- **Status:** `Approved`
- **Related Paths:** `SocialService.java`, `SocialController.java`, `AdultDomainModels.java`, `social-api.ts`, `SocialFriendsWorkspace.tsx`, `CommunityHubClient.tsx`

## 1. Problem & Goal
- DM thieu danh sach hoi thoai, mat badge chua doc khi F5, khong co quote-reply, reaction, typing indicator, xoa/sua tin, va bo cuc mobile chua kieu master-detail nhu Telegram.

## 2. Functional Requirements
- `FR-1`: Endpoint `GET /api/v1/social/dm/conversations` tra danh sach hoi thoai da co tin nhan (peer info, tin cuoi, thoi gian, `unreadCount` that tu store), sap xep theo `lastMessageAt DESC`.
- `FR-2`: Ho tro `replyToId`, `reactions` (emoji co ban), `edit`/`delete` tin nhan cua chinh minh trong DM va `POST /api/v1/social/dm/{peerId}/typing` (SSE ephemerally, khong ghi dia).
- `FR-3`: Phan trang lich su DM theo cursor/beforeId de hoi thoai dai khong lag.
- `FR-4`: Giao dien `/ban-be` va `/phim18/ban-be` chia 2 cot kieu Telegram: cot trai (tim kiem `admin`/`@admin`, tab Tat ca / Chua doc / Ban be / Loi moi, list hoi thoai + preview + badge), cot phai (header trang thai, vach ngay, bong bong tin nhan gom cum theo tac gia, quote-reply, reaction bar, tick `✓/✓✓` da xem, typing 3 cham).
- `FR-5`: Tren mobile `<lg`, dung master-detail chuyen man (danh sach <-> khung chat) co nut quay lai, dem safe-area day va input chong che boi bottom nav.

## 3. Security & Admin Control
- Kiem tra `socialDmEnabled` / block list o server; chi tac gia moi sua/xoa tin cua minh; gioi han rate-limit cho typing va react; ma hoa/escape text chong XSS.

## 4. Acceptance Criteria
- [ ] F5 van giu nguyen danh sach hoi thoai va badge tin chua doc.
- [ ] Reply, reaction, sua/xoa tin, tick da xem va typing indicator hoat dong realtime qua SSE.
- [ ] Mobile 375px su dung muot dang master-detail, khong mat nut gui hoac cat chu.
- [ ] Backend tests + Frontend `tsc` / `eslint` / `build` pass.
