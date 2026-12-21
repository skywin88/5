---
trigger: glob
globs: frontend/src/app/(admin)/**,frontend/src/components/admin/**,frontend/src/components/ads/**,frontend/src/lib/admin-*.ts,backend/**/admin/**,backend/**/Admin*,backend/**/PublicLayout*,backend/**/WatchRoom*,backend/**/ViewerAuth*
description: Luat kien truc & dong bo cho he thong Admin Panel moi cua RapPhim
---

# Luat Admin Panel Moi & Dong bo Toan He thong

Ban quy tac tu khoa de dam bao Admin moi nhe RAM, tach module sach, khong co nut gia va dong bo 100% tu Backend toi trang nguoi xem.

## 1. Cam Nut Gia (Zero Dead Control)

- Moi truong trong `SiteConfig`, `HeroConfig`, `LayoutConfig`, `AdsConfig`, `AdItem`, `SecurityConfig` hay bat ky form nao tren `/admin` **bat buoc** phai duoc tieu thu boi it nhat 1 thanh phan dang chay that ngoai trang nguoi xem hoac tang xu ly Backend ngay trong cung pha trien khai.
- Khong tao input/cong tac cho tinh nang "de sau moi noi". Neu chua lam tang thuc thi, khong ve UI.

## 2. Tran Kich Thuoc File & Tach Module

- **Khong tai tao file don khoi (`AdminPortal.tsx` 1.681 dong).**
- Moi component/module trong `frontend/src/components/admin/` va moi service/controller trong `backend/.../admin/` giu muc tieu **<= 450 dong**, **tran cung 600 dong/file**.
- Chia giao dien theo Route Group `frontend/src/app/(admin)/admin/**` co layout rieng (khong dinh `<Sidebar />` cua trang xem phim); `/cms` chi chuyen huong `308` sang `/admin`.

## 3. Tran Bo Nho & O Dia Ben Vung (`-Xmx384m`..`640m`)

- **100% du lieu ben vung nam trong thu muc `/app/data` cua Backend** (`rapphim-data`), ghi bang file `.tmp` + `ATOMIC_MOVE` (hoac `REPLACE_EXISTING`) **truoc khi** cap nhat trang thai trong RAM.
- Cam ghi file cau hinh/media trong `frontend/src/app/api/**` (truong hop HLS rules cu phai chuyen ve Backend).
- Moi danh sach dong (audit log, lich su IP, session nguoi xem, bao cao loi, binh luan, telemetry, phien ban khoi phuc) **bat buoc** co hang so `MAX_*` va co che cat du lieu cu (ring-buffer / TTL) de khong gay OOM.
- Dung `ffmpeg` co san trong container `backend` voi `Semaphore(1)` chi cho cat/nen preview ngan 15-30s (Hero Banner) va tao thumbnail; **khong** transcode full phim dai.

## 4. Bao mat & Quyen Han (RBAC + Crypto)

- Mat khau nhan su va nguoi xem deu bam bang `PBKDF2WithHmacSHA256` (>= 65.536 vong).
- Khoa bi mat ky HMAC phien Admin phai doc tu env hoac luu ben vung trong JSON khoi dong, khong de mat phien khi khoi dong lai may chu neu da co state.
- Khong bao gio tra nguoc gia tri khoa API (`zcloudApiKey`, `tmdbAccessToken`, `smtpPassword`) qua HTTP; chi tra `set`, `source`, `shape`.
- Kiem quyen RBAC chi tiet theo tung module va tung thao tac (`view`, `create`, `edit`, `delete`) tai ca Backend controller lan Admin UI.

## 5. Dong bo 4 Tang & Quy uoc Repo

- Moi thay doi xuat ban tu Admin tang `configVersion` (hoac `layoutVersion`), phat `BroadcastChannel` + SSE/Pulse xuong trinh duyet nguoi xem va bo qua cache tinh khong phu hop.
- React Compiler dang TAT: moi callback/object/array truyen xuong hook hay component con dung `useCallback`/`useMemo`.
- Khong them thu vien UI/icon ngoai `package.json`; tai su dung token CSS `--canvas`, `--surface`, `--brand`, `--ux-*` va thu vien `HeroBanner`, `MovieCarousel`, `CreativeRenderer` cho Live Preview.
- Comment & commit: tieng Viet **khong dau**. Chuoi hien thi nguoi dung: tieng Viet **du dau**. Khong import `com.fasterxml.jackson.*` trong `backend/`.

## 6. Kiem chung Sau Moi Pha

Truoc khi ket thuc mot pha: chay `node scripts/verify-admin-sync.mjs`, `frontend: npx tsc --noEmit && npx eslint .`, va `backend: ./mvnw -q -o test`. Khong pass khong bao xong.
