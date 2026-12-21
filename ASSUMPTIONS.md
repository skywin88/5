# Kiến Trúc & Giả Định Kỹ Thuật — Phân Hệ Phim 18+ (`/phim18`)

> Tài liệu đối chiếu codebase thực tế của `anhuy-phim` (`Spring Boot 4.1.1 / Java 17 + Next.js 16.3.4 / React 19 / Tailwind v4`) cho lộ trình triển khai [phim18_prompt_v2.md](file:///C:/Users/ADMIN/.gemini/antigravity/brain/4db3212c-2e8b-4001-96ac-317c13da2c2a/phim18_prompt_v2.md).

---

## 1. Bảng Kiểm Kê Module Hiện Có ("Tái sử dụng — Mở rộng — Làm mới")

| Nhóm chức năng | Hiện có trong repo | Trạng thái | Hướng tích hợp (`/ponytail`) |
| :--- | :--- | :--- | :--- |
| Backend Core | Spring Boot 4.1.1 (`tools.jackson.*`), Caffeine Cache, JSON `AtomicFiles` | **Giữ nguyên** | Site chính tiếp tục chạy JSON + Caffeine không đổi. |
| PostgreSQL + Redis | Chưa có trong `pom.xml` / `docker-compose.yml` | **Làm mới (cô lập)** | Đặt sau `rapphim.adult.infra-enabled=false` (mặc định tắt) + `docker-compose.adult.yml`. Không ảnh hưởng `CacheConfig`. |
| Xác thực & RBAC Admin | `AdminAuthService`, `AdminAuthModels`, `AdminRbacMatrix` (5 vai trò, 8 module) | **Mở rộng** | Thêm module `"adult"` + 2 vai trò `"compliance"`, `"finance"`, auto-nâng cấp `admin-rbac.json` an toàn. |
| Tài khoản người xem | `ViewerAuthService` (Google + Email OTP + `tier=free/vip` + `library`) | **Giữ nguyên + Mở rộng** | Bổ sung `dob`, `adultConfirmedAt` và hồ sơ `/u/[handle]` tách riêng lịch sử/đã lưu 18+. |
| Cloudflare R2 SigV4 | `ShortDramaService.listR2Slugs` + cron `00:00`/`06:00` VN | **Tái sử dụng & Mở rộng** | Tạo `R2S3Client` dùng JDK `HttpClient` (PUT, GET, DELETE, CopyObject, Presigned Multipart, ListObjectsV2). |
| FFmpeg & Thumbnail | `AdminMediaService` (`ffmpeg`, `ffprobe`), `ThumbnailService` (`-ss 5`) | **Tái sử dụng + Worker rời** | Dịch vụ `worker/` tách riêng chạy trên VPS upload: 1080p, segment `2s` đuôi `.jpg`, `thumbnail=n=45`, `preview.mp4` `-an`, xóa EXIF `-map_metadata -1`. |
| Xem chung + Mic | `WatchRoomService` (`SseEmitter` + WebRTC Mesh + `RAPPHIM_TURN_*`) | **Mở rộng** | Thêm `roomScope="adult"`, giới hạn cứng 5 người qua Redis Lua / lock, tắt camera/share screen, chat 24h. |
| Quảng cáo & Signal | `AdminStateService` (`21` `AdPlacementType`), `SiteFooter` + `AdminStudioModels` (`Signal`) | **Mở rộng** | Thêm `scope` (`main|adult|all`), chuẩn hóa `<SignalContact />` toàn site. |
| Frontend Middleware | `frontend/src/proxy.ts` (`KNOWN_EXACT_PATHS`, IP ban, `viewer_session`) | **Mở rộng** | Bổ sung whitelist `/phim18/*`, `/u/*`, `/ban-be` + kiểm tra HMAC cookie `adult_gate` khi cờ bật. |

---

## 2. Thiết Kế Tối Ưu Bucket Duy Nhất `helloworld` Trên Cloudflare R2

Toàn bộ dữ liệu 18+ dùng chung bucket **`helloworld`**, chia làm **3 prefix gốc** để tách rạch ròi quyền truy cập và tránh lộ nội dung chưa duyệt / giấy tờ KYC:

| Prefix trên bucket `helloworld` | Mục đích | Cơ chế bảo vệ & tối ưu chi phí |
| :--- | :--- | :--- |
| `adult-private/raw/{type}/{videoId}_{token}/source.ext` | Video gốc browser upload thẳng qua Presigned Multipart | **Không công khai**: Edge WAF trên custom domain chặn `403` path `/adult-private/*`; **xóa ngay lập tức** sau khi Admin duyệt hoặc sau 24h nếu upload dang dở. |
| `adult-private/hls/{type}/{videoId}_{token}/...` | HLS 1080p (segment `2s` đuôi `.jpg`), `preview.mp4`, posters | Chỉ phát qua URL ký ngắn hạn từ Backend cho Admin/Moderator lúc chờ duyệt (`PENDING_REVIEW`). |
| `adult-kyc/{userId}/{docId}.enc` | Ảnh giấy tờ & selfie xác minh người đóng góp | **Mã hóa AES-256-GCM tại app** trước khi `PUT` lên R2 (`ADULT_KYC_ENCRYPTION_KEY`); Edge chặn `403`; chỉ `compliance`/`super_admin` giải mã + ghi `AuditLog`; tự xóa sau TTL cấu hình. |
| `adult-public/{category}/{slug}/...` (`hentai`, `phim18`, `reels`) | Nội dung đã duyệt xuất bản | Dùng S3 `CopyObject` nội bộ R2 chuyển từ `adult-private/hls/...` (0 băng thông ra ngoài); bắt buộc **tắt Cloudflare Image Resizing / Polish** trên custom domain để `.jpg` mang `Content-Type: video/mp2t` phát mượt trên `hls.js`/iOS. |

### Lịch Quét R2 & Giảm Class A
- Tự động quét R2 `ListObjectsV2` (cho `phimngan/` và kho tự up tay `adult-public/hentai/`, `phim18/`, `reels/`) chỉ chạy **2 lần/ngày lúc `00:00` và `06:00` (`Asia/Ho_Chi_Minh`)** kèm nút quét thủ công trong Admin.
- Khi video được Admin duyệt hoặc VPS Worker hoàn tất: Backend cập nhật DB + manifest JSON ngay, **không** dùng cron `ListObjectsV2` để tìm phim đã upload qua web.

---

## 3. Quy Định Chốt Cho Các Mục Còn Lại
1. **Quyền đăng video:** User/Uploader đã duyệt **chỉ** đăng vào **`Reels`** (`REELS`) và **`Phim 18+`** (`MOVIE_18`). Mục **`Hentai`** (`HENTAI`) khóa cứng ở cả UI lẫn Backend API (`403 Forbidden`) với User — chỉ Admin được tự đăng hoặc đồng bộ từ `hentai/`.
2. **Xác minh Uploader:** Loại bỏ hoàn toàn SMS OTP → dùng **Email OTP (SMTP)** + **Ảnh giấy tờ + Selfie cầm giấy tờ**.
3. **Thông số kỹ thuật Transcode (`worker/`):** Duy nhất **1080p** (không cắt đa bậc 360/480/720 gây x3 Class A), segment **2 giây** (`seg_%05d.jpg`), xóa metadata (`-map_metadata -1`), SHA-256 chống đăng lại với `blocked_hash`, không dùng pHash.
4. **Preview không tiếng (`preview.mp4`):** PC kích hoạt sau hover `300ms`; Mobile **chỉ** phát khi dừng cuộn và chạm giữ trực tiếp lên thẻ phim.
5. **Xã hội toàn site & TV Mode:** Kết bạn `/ban-be`, `/u/[handle]`, DM, thông báo dùng chung cả `/phim18` và `/phimhay`; TV Mode (`data-device="tv"`, D-pad, QR Login) triển khai theo Phase 6.
6. **Các tham số mặc định cấu hình được trong Admin:**
   - `adult.enabled`: `false` (tắt hoàn toàn cho tới khi Admin bật từng bước)
   - `adult.approval.mode`: `manual_all` (chỉ chấp nhận `manual_all` | `trusted_skip`; cấm giá trị tắt duyệt)
   - `adult.neutralExitUrl`: `/phimhay`
   - `adult.gateCookieTtlDays`: `30`
   - `adult.reviewEtaHours`: `24-72`
   - `adult.rooms.maxMembers`: `5`
   - `adult.rankWeights`: `upload=10, view=1, like=3, penalty=50`
