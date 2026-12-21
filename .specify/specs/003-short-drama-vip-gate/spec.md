# Spec 003: Short Drama Episode 2+ VIP Gate

- **Spec ID:** `003-short-drama-vip-gate` | **Status:** `In Progress`
- **Linked from:** `.specify/specs/INDEX.md` (extends, does not supersede `AGENTS.md`)

## 1. Requirements
- **FR-1 (Backend Gate):** `MovieController` + `ShortDramaService`: khi khach hoac tai khoan chua VIP (`!vipActive`) goi chi tiet phim thuoc `phimngan` hoac `short-*`, chi tra luong phat (`linkEmbed`, `linkM3u8`) cho **Tap 1 (`episodeIndex == 0`)**; tu **Tap 2 tro di (`episodeIndex >= 1`)** xoa sach link stream, dat `vipLocked = true` tren `Episode` DTO.
- **FR-2 (Frontend Gate & Paywall):** `MovieWatchClient.tsx` & `ShortDramaPlayer.tsx` kiem tra `vipActive`: neu `!vipActive` va `episodeIndex >= 1` (ke ca khi bam nut `Tap`, phim tat `ArrowDown`/vuot sang tap 2, hoac `onEnded` tu chuyen tap 2), khoa phat video va hien overlay **Nang cap VIP de xem tiep tu Tap 2** (kem nut Dang nhap / Nang cap VIP va nut quay lai Tap 1). Giu nguyen Tap 1 mien phi cho ca Khach va Acc thuong.

## 2. Acceptance Criteria
- [ ] Unit test backend xac minh API chi tiet Phim Ngan che link tap 2+ voi Khach/Free va giu du voi VIP.
- [ ] Frontend build & test xac minh khong the mo/tu dong phat tap 2+ khi `!vipActive`.
