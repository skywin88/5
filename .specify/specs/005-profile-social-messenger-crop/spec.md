# Spec 005: Profile Fields, Private >18 Gate, Tiered Avatar/BG/GIF, FB Cropper & Messenger + Admin

- **Spec ID:** `005-profile-social-messenger-crop` | **Status:** `In Progress`
- **Linked from:** `.specify/specs/INDEX.md` (extends, does not supersede `AGENTS.md`)

## 1. Requirements
- **FR-1 (Profile Personal Info + >18 Verification):** Luu va cap nhat tu Profile ca nhan (`/ho-so`, `/phim18/tai-khoan`): `country`, `city`, `gender`, `relationshipStatus`, `sexualOrientation`, `dob` (`YYYY-MM-DD`), `bio` (toi da 1000 ky tu), nut `Lưu thay đổi`. Tu `dob` tinh `adultVerified` (`age >= 18`).
- **FR-2 (Private Video `>18` Gate):** `AdultVideoRecord` them `visibility` (`PUBLIC` | `PRIVATE_AGE_18`). Khi `visibility = PRIVATE_AGE_18`, form `/phim18/dang-video` cho chon che do rieng tu, va `AdultPlaybackService.getPlaybackInfo` + `serveStreamAsset` chan `403 AGE_18_REQUIRED` neu khach chua dang nhap hoac tai khoan chua du `18+` theo `dob`.
- **FR-3 (Tiered Avatar / Background / Animated GIF Rights):**
  - **Acc Thuong:** chi duoc tai avatar anh tinh (`JPG/PNG/WebP`); chan anh nen va GIF.
  - **Acc VIP:** duoc tai avatar tinh + anh nen tinh (`vipBgUrl`); KHONG cho GIF neu khong phai Mod hoac chua duoc Admin chi dinh.
  - **Mod (`communityRole == "mod"`) & User duoc Admin chi dinh (`gifAvatarAllowed == true`):** duoc tai **avatar GIF dong va anh nen GIF dong**; giu nguyen file `.gif` de phat chuyen dong o moi noi.
- **FR-4 (Facebook-Style Image Cropper Modal):**
  - Tai `/ho-so` va `/phim18/tai-khoan`, khi chon file Avatar (tron `1:1`) hoac Anh nen (`16:9`) mo `ImageCropModal` cho keo vi tri + phong to/thu nho (`zoom 1x-3x`).
  - Anh tinh: cat qua `<canvas>` truoc khi upload.
  - GIF dong (Mod / Admin-chi-dinh): giu nguyen file `.gif` goc khi upload va luu `avatarCrop` / `bgCrop` (`{ x, y, scale }`, mac dinh `{ 50, 50, 1 }`) de `AvatarWithFrame` & anh nen render dung vung cat ma **van chuyen dong 100%**.
- **FR-5 (Public Profile, Background Visibility & Facebook+Messenger UX):**
  - `SocialService.toProfileView` tra day du `bannerUrl` (tu `vipBgUrl` neu VIP/Mod), `nameTier`, `vipActive`, `communityRole`, `gifAllowed`, `avatarCrop`, `bgCrop`, `country`, `city`, `gender`, `relationshipStatus`, `sexualOrientation`, `bio`, `subscriberCount`.
  - `/u/[handle]` & `/phim18/kenh/[handle]` hien thi hinh nen VIP/Mod (hoac GIF dong cua Mod), thong tin gioi thieu, nut Ket ban / Theo doi / Nhan tin Messenger / Moi xem chung.
  - `/ban-be` & `/phim18/ban-be` (`SocialFriendsWorkspace`): giao dien Facebook + Messenger 2 cot (tim ban, goi y, loi moi, block, chat DM realtime SSE co trang thai online & unread badge).
- **FR-6 (Full Admin Controls):** Admin `UsersWorkspace` & `AdultSettings`/Social panel cho phep: bat/tat quyen `Cho phep dung GIF dong` (`gifAllowed`) cho tung user, an/xoa hinh nen hoac avatar vi pham, bat/tat cho xem profile/anh nen cong khai, khoa ket ban/DM tung user, xem & xoa tin nhan DM vi pham, chinh sua thong tin tuoi/ho so.

## 2. Acceptance Criteria
- [ ] Unit test backend kiem tra `PRIVATE_AGE_18` (`<18` bi chan, `>=18` xem duoc), phan quyen GIF (Free/VIP bi chan neu khong co quyen, Mod & Admin-granted duoc up GIF), public profile tra `bannerUrl` + metadata crop.
- [ ] Giao dien Crop Modal hoat dong cho ca anh tinh va GIF dong; xem `/u/[handle]` thay dung anh nen & thong tin cua VIP/Mod.
