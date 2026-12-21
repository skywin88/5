# Spec 018 — Gemini Interactions Bot (Per-User DB/48h/Quota), MovieInfo Key Fix, Watch-Page Redesign, Dual Home Banners, Card Chamfer, Chat TTL 24h/48h, Channel Info, Collapsible Filter & /phim18/hentai Portrait

## Trang thai
`Approved` — Dang trien khai song song 5 nhanh (2026-12-21).

## Lien ket
- Dang ky tai `.specify/specs/INDEX.md:24`.
- Khong thay the dac ta cu; tiep noi `017-login-upload-admin-qr-emoji-bot-phim18-ux`.

## Bao mat (BAT BUOC)
- KHONG hardcode, commit, log, hoac echo `GEMINI_API_KEY` trong ma nguon / `.env.example`.
- Doc key duy nhat tu bien moi truong `GEMINI_API_KEY` (va `GEMINI_MODEL=gemini-4-hydrogen`).
- Khong gui PII (email/password/token/IP) hay du lieu `/phim18` len API ngoai.
- Khuyen nghi nguoi dung xoay (rotate) API key vua dan trong khung chat.

## Pham vi thay doi
1. **Backend Gemini Interactions Bot (`BotHistoryService`, `BotController`)**: `data/bot-history.json` ghi nguyen tu theo tung `userId`, TTL 48h, toi da 25 tin/tai khoan, quota `30/ngay` (thuong) / `80/ngay` (VIP), goi `POST https://generativelanguage.googleapis.com/v1beta/interactions` voi model `gemini-4-hydrogen`, fallback an toan neu thieu key hoac loi upstream.
2. **Community Mod-only Delete + TTL 24h / 48h**: chi `Mod`/`Admin` toan site duoc xoa tin nhan/chu de; chu phong hien thi `"Quản Trị Viên"` (khong phai `mod`); xoa tin + anh upload qua 24h; xoa chu de/phong do user tao qua 48h (KHONG xoa phong ghim hoac phong cua Mod/Admin).
3. **Cards, HeroBanner, Marquee & Dual Home Banners**: giam `--ux-radius-card` (`0.3125rem`), Top 10 `.top10-chamfer`, HeroBanner `.hero-wipe-in` trai->phai, `PosterMarqueeBackdrop` ro/sang hon (`opacity-[0.42]`), 2 banner canh nhau o trang chu (`lg:grid-cols-2`, Trai = phim bo ngau nhien, Phai = kinh di/phim tap, 0 trung slug).
4. **Fix loi `key` prop tren `/phim/[slug]`** (`MovieInfoClient` / `phim/[slug]/page.tsx:249`).
5. **Thiet ke lai khung duoi video (`MovieWatchClient`, `RelatedMovies`)**: bo box frost chong cheo; thanh hanh dong 1 hang; 2 cot can doi (trai: summary + tabs `Bình luận` / `Chương` / `Đánh giá`; phai: `Chọn Server` + luoi nut so tap vuong + `Diễn viên`); `Phim đề xuất` chuyen xuong thanh hang ngang.
6. **`@vuaphimbot` Frontend + `/phim18/ban-be` Mobile + Channel Info Telegram**: bo chu `"Không bịa dữ liệu"`, luu rieng theo `userId` qua backend DB + hien quota, them `--tg-top-offset` cho `/phim18/ban-be`, Channel Info modal (avatar lon, member count, QTV + nguoi bo nhiem, QR that, tabs `Media | Links | GIF`).
7. **Collapsible `Bộ lọc` & `/phim18/hentai` full-width the doc**: an 40+ pill vao nut `Bộ lọc` (`Lọc kết quả →` / `Đóng`), ho tro `orientation="portrait"` (`aspect-[2/3]`), bo cuc full-width tham chieu `rapphim.vip/anime` voi mau VuaPhim (sidebar `Top Trending` 3-col + main `9-col`).
