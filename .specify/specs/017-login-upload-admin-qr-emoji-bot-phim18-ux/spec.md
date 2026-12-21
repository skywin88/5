# Spec 017 — Login Wall, Upload Approval->FFmpeg->R2, Admin Drawer Fix, Real QR, Emoji.gg, Local Movie Bot, Phim18 Redesign & Preview <=0.5s

## Trang thai
`Approved` — Nguoi dung chot toan bo quyet dinh ngay 2026-12-21:
- Muc 1: De du 8 muc tren thanh dieu huong di dong web chinh.
- Muc 2: Dong y cai `qrcode` + `@types/qrcode`.
- Muc 3: Phuong an A — chi xac minh 18+ 1 lan duy nhat (cookie dai han + khong hoi lai).
- Muc 4: Loai bo chuoi `RTA-5042-1996-1400-1577-RTA` khoi moi noi hien thi & metadata.
- Muc 5: Upload -> `PENDING_REVIEW` -> Admin duyet -> FFmpeg `segment.jpg` day len R2 prefix `@handle` -> `READY_TO_PUBLISH` -> Admin bam Cap nhat (hoac theo chu ky auto-publish admin dat).
- Muc 6: Tam giu nguyen emoji hien tai (tinh sau). Van lam khung thong tin phong chat khi bam header.
- Muc 7: `@vuaphimbot` ghin trong `/cong-dong` & `/ban-be`, truy cap kho phim that + xu huong xem, 0 API ngoai, 0 bia.

## Lien ket
- Duoc dang ky tai `.specify/specs/INDEX.md:23`.
- Khong thay the dac ta cu nao; tiep noi `016-visual-refresh-marquee-progress-login-search-deploy`.

## Bang kiem day du 100% yeu cau (14 anh + van ban)

### A. Trang Dang nhap (Anh 1 & Anh 2)
- Thu nho khung dang nhap mot chut (`LoginGateClient.tsx:979` `max-w-[420px]` -> ~`380px`, padding gon).
- Tang do ro/sac net cho anh nen poster sau (`LoginGateClient.tsx:891` `.u228-wall-img` dang `opacity: .58; brightness(.76)` -> sang/ro hon, giam scrim).
- Sua loi mang den trong ben phai desktop (Anh 2): `buildPosterWallRows` (`LoginGateClient.tsx:133-139`) chi co `perRow = 6` anh, khi xoay `-12deg` + drift trai de lo khoang den ben phai -> tang so anh/hang (lap du 12-16 poster/hang, `w-[160vw]`, offset can giua) de kin 2 ben.

### B. Tai video `/phim18/dang-video` (Anh 3)
- **Nguyen nhan loi da do duoc**: `task-1252.log:66-73` -> `POST /api/v1/adult/upload/init` loi `IllegalStateException: Cloudflare R2 từ chối xác thực (HTTP 403)` tai `R2S3Client.java:696` -> `GlobalExceptionHandler.java:147` tra message chung `"Không thể xử lý hoặc lưu trữ dữ liệu lúc này."`.
- **Doi quy trinh dung yeu cau**: hien tai `AdultWorkerService.java:301` chay worker/FFmpeg xong moi dat `PENDING_REVIEW`. Se doi sang:
  1. Upload -> luu tam + `PENDING_REVIEW` (chua chay FFmpeg).
  2. Admin duyet (`APPROVE`) -> moi tao FFmpeg job chia nhieu `segment.jpg` -> day len R2 vao prefix rieng cua user (`adult-private/<userId>/...` hoac `<prefix>/<handle>/...` — can chot!).
  3. Admin bam **Cap nhat phim / Publish** -> video moi hien tren web.
- Can sua ma loi on dinh khi R2 tra 403 (khong nuot thanh 500 chung chung).

### C. Loi giao dien Admin `UserDetailDrawer` (Anh 4)
- **Nguyen nhan da xac minh**: `AdminWorkspaceShell.tsx:1058` boc workspace trong `<div key={activeWorkspace} className="motion-fade-up">`. `transform` giu lai cua animation tao containing block moi, nhot `position: fixed; inset: 0` trong `UserDetailDrawer.tsx:240` (va moi drawer/modal khac: `AdEditorDrawer`, `CmsMovieEditorDrawer`, `MovieOverrideDrawer`, `RoomDetailDrawer`).
- **Huong sua**: Render drawer qua `createPortal(..., document.body)` (hoac bo `transform` o container ngoai sau khi ket thuc animation).

### D. Thong tin Phong Chat + >3000 Emoji tu `emoji.gg` (Anh 5)
- Bam vao thanh header **`Phòng Chat Cộng Đồng`** (`CommunityHubClient.tsx`) -> mo modal/drawer thong tin phong: so thanh vien online/tong, danh sach Quan tri vien (`Mod`/`Admin`), quy dinh.
- Them bo `> 3000` emoji pho bien tu `https://emoji.gg` — **Can chot truoc khi lam**: tai pack ve tu host (R2/static) hay nhung URL, co loc NSFW/ban quyen khong, chia trang/tim kiem de khong nang RAM mobile.

### E. Thiet ke lai `/phim18` (Anh 6, Anh 12, Anh 14 + dong bo mau + phan trang + top phim)
- **Anh 6**: khu de xuat phim `/phim18` chon **ngau nhien** theo layout gọn (banner/list ngang co chuyen dong kieu `/phim-ngan`).
- **Anh 12**: xoa bo chuoi `RTA-5042-1996-1400-1577-RTA` o `adult-gate.ts:5`, `AdultShellChrome.tsx:691`, `AdultGateModal.tsx:102`, `phim18/layout.tsx:40`, `AdultSettingsService.java:41` (can chot: xoa ca `<meta name="RATING">` hay chi an UI).
- Them nut/o **Tim kiem** ngay tren header/top `/phim18` (hien `AdultCatalogBrowser.tsx:104` da co search o trang con nhung `phim18/page.tsx` chua noi bat).
- **Anh 14**: thiet ke lai khoi **"Hạng mục"** o `/phim18` gon gang (grid 2-3 cot/icon dong bo mau web chinh thay vi pill tran lan + nut `Đăng video` xanh lech tong).
- **Phan trang `/phim18`**: them thanh so trang `1, 2, 3...` cuoi `phim18/page.tsx` (hoac dong bo voi `AdultCatalogBrowser`).
- **Dong bo mau `/phim18`** voi web chinh (`--brand`, `--brand-fg`, `--canvas`, `--surface`, `--border`).
- **Bo xac minh 18 tuoi moi lan bam `/phim18`**: can chot la (a) chi bo hoi lai sau lan xac nhan dau tien (cookie dai han / luu theo tai khoan) hay (b) tat gate mac dinh cho tat ca?

### F. Banner `/phim-ngan` & `"Đề xuất nổi bật"` (Anh 7 & Anh 8)
- Anh 8 (`ShortDramaHubClient.tsx`): thu gon co chu `"Xem nhanh từng tập, cuốn trọn từng phút"` cho vua van (khong be toan banner), tang nhe do dam cua `PosterMarqueeBackdrop` (vi du `opacity-[0.34]`) nhung giu scrim toi sau chu de de doc.
- Anh 7 (`FeaturedSpotlightStrip.tsx`): tang nhe do dam marquee sau the mobile cho hai hoa voi Anh 8.

### G. The phim kieu Anh 9
- Tinh chinh the **Top 10** (so outline nghieng nam duoi goc trai anh + `FHD`, `Phần 1`, `Hoàn Tất`) va the **"Xem Gì Hôm Nay?"** (bo tron sach, `111 phút` / `⭐ 5.5` tren anh, ben duoi `Title` dam / `Origin` nghieng / `2026 ⭐ 5.5` + pill quoc gia).

### H. Bot de xuat phim kieu Telegram (khong API ngoai) + sua de avatar (Anh 10)
- Tao **bot de xuat phim noi bo** (KHONG dung LLM/API ngoai): tra loi rule-based + tu khoa/the loai/nam/tam trang/quoc gia + diem khop tu kho phim that cua server (vd: "buon", "kinh di", "phim han 2026", "ngan", "random", "top 10"), nut bam nhanh "Xem ngay" / "Doi phim khac". Co the xuat hien nhu 1 phong/contact trong `/cong-dong` & `/ban-be`.
- Sua luon loi nhin thay tren Anh 10: canh avatar badge de len tieu de `"123"` trong header phong chat mobile.

### I. QR that cho nut chia se (Anh 11)
- `CommunityHubClient.tsx:1545,2721` dang ve `CommunityShareEmblem` **gia**. Can cai goi nhe `qrcode` (hoac `qrcode.react` — **PHAI hoi duyet cai dependency theo `AGENTS.md`**) de sinh QR that tu `window.location.href` (hoac URL phong / ho so o `SocialFriendsWorkspace.tsx`).

### J. Crash `toLocaleString` (Anh 13)
- Cac diem goi `.toLocaleString("vi-VN")` thieu null guard `?? 0`:
  - `app/(adult)/phim18/bang-xep-hang/page.tsx:153,157,160`
  - `app/(adult)/phim18/kenh/[handle]/page.tsx:284,288`
  - `app/u/[handle]/page.tsx:293,296`
  - `components/admin/ads/AdsWorkspace.tsx:313`
  - `components/adult/AdultCreatorAnalyticsTab.tsx:254,411,414,417,420`
- Tao helper an toan `formatNum(val)` dung `Number(val ?? 0).toLocaleString("vi-VN")` hoac guard `?? 0` tai cho.

### K. Preview Mobile `~0.5s` (hien user cam thay `~3s`)
- **Ngoai `longPressMs = 350ms`**, can kiem va cat tre o 3 khau:
  1. `CardPreviewVideo.tsx:21`: doi `DEFAULT_HOLD_DELAY_MS` tu `500` -> `250-350ms` (dong bo `use-card-preview.ts`).
  2. Prefetch URL preview ngay khi cham (`onTouchStart`) / khi the vao viewport (`IntersectionObserver`) thay vi doi het `longPressMs` moi goi `/api/movies/.../preview`.
  3. Tren mobile preview: uu tien phat tu **segment dau tien** (khong random seek sau `loadedmetadata` vi seek xa buoc tai lai segment moi, gay tre 1.5–2.5s tren 4G!).

### L. Keo `Anime`, `Tìm kiếm`, `Phim 18+` ra khoi `Danh mục` web chinh
- **Mau thuan can hoi ro**: truoc do da chot **5 nut day** (`Trang chủ | Phim ngắn | Xem chung | Danh mục | Cá nhân`). Neu keo them 3 muc (`Anime`, `Tìm kiếm`, `Phim 18+`) thanh **8 nut**, se khong vua thanh 5 nut tren dien thoai 360px.

### M. Moi muc phim co Top phim nhieu luot xem + Banner di chuyen
- Dong bo `Trending` / `Top xem nhiều` + `PosterMarqueeBackdrop` cho cac trang muc phim (`phim-bo`, `phim-le`, `the-loai`, `quoc-gia`, `duyet`, `phim18`).

## Nghiem thu (sau khi duyet & code)
- `npx tsc --noEmit`, `npx eslint`, `npm run build` exit 0.
- `mvnw.cmd -q -o test` xanh cho backend upload/worker/settings.
- Browser check + screenshot xac nhan `/login` (mobile+desktop), Admin drawer, QR that, `/phim18`, `/cong-dong`, `toLocaleString`.
- `graphify update .`.
