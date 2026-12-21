# Spec 004: Remove Gmail OTP & Creator Realtime Analytics

- **Spec ID:** `004-creator-analytics-realtime` | **Status:** `In Progress`
- **Linked from:** `.specify/specs/INDEX.md` (extends, does not supersede `AGENTS.md`)

## 1. Requirements
- **FR-1 (Remove Gmail OTP):** Xoa bo rang buoc `EMAIL_OTP_REQUIRED` trong `AdultUploaderService.apply(...)`, go bo endpoint `/email-otp/*` va giao dien nhap ma OTP Gmail trong `/phim18/tai-khoan`.
- **FR-2 (Subscriptions & Rich Daily Stats):**
  - Bo sung `ChannelSubscriptionRecord(subscriberUserId, creatorUserId, createdAt)` trong `AdultWarehouseStore` + endpoint `POST /api/v1/adult/channels/{handle}/subscribe` va dem tong nguoi dang ky.
  - Mo rong `AdultDailyStatRecord` ghi nhan them `watchSeconds`, `comments`, `tokensEarned` theo ngay (`heartbeat` tang `watchSeconds`, `postComment` tang `comments`).
- **FR-3 (Creator Realtime Analytics Page):**
  - API `GET /api/v1/adult/me/analytics?range=today|7d|30d|365d` tra 6 chi so tong hop (`views`, `watchMinutes`, `tokens`, `likes`, `comments`, `subscribers`), du lieu bieu do theo ngay/gio (`currentSeries` vs `previousSeries`), bang `topVideos`, danh sach `recentSubscribers` ho tro tim kiem, va day su kien SSE `analytics_tick` realtime khi co view/like/comment/subscribe moi.
  - Trang `/phim18/tai-khoan` tab `Thống kê` hien thi dung 6 o KPI, bieu do 2 duong (`kỳ này` xanh duong vs `kỳ trước` xam), bang video noi bat va danh sach nguoi dang ky moi co o tim kiem.

## 2. Acceptance Criteria
- [ ] Dang ky Uploader khong hoi OTP Gmail.
- [ ] Unit test backend kiem tra analytics `today|7d|30d|365d` va `subscribe` + UI tab `Thống kê` hoat dong.
