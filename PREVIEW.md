# Hệ thống Hover Video Preview (Trang chủ Popup & `/phim18` Inline + Worker FFmpeg R2)

Tài liệu đặc tả vận hành, kiến trúc, cấu hình Admin, quy trình Backfill và xử lý sự cố cho tính năng **Hover Video Preview** trên monorepo `anhuy-phim` (`backend/` Spring Boot, `worker/` Node FFmpeg + R2 SigV4, `frontend/` Next.js 16 App Router).

---

## 1. Kiến trúc tổng thể

### 1.1 Tách biệt 2 chế độ UX (Trang chủ vs `/phim18`)

| Bề mặt | Component chính | Hành vi Desktop | Hành vi Mobile / Touch | Hành vi TV D-pad |
| :--- | :--- | :--- | :--- | :--- |
| **Trang chủ (`/phimhay`, slider, lưới phim)** | `MovieCard` + `MovieHoverPreview` | Rê chuột sau `previewHoverDelayMs` (~300ms) mở thẻ **popup nổi (Portal)** và tự phát trailer/video ngay trong popup | Mặc định **`tap`** (chạm thẻ mở popup & phát ngay trong popup), hỗ trợ đổi sang `longpress` hoặc `off` | Focus vào nút `Xem trước` sau ~400ms mở popup (`Esc` / nút đóng trả focus về thẻ khi không chuyển sang thẻ khác) |
| **Khu `/phim18` (`MOVIE_18`, `REELS`, `HENTAI`)** | `AdultVideoCard` + `CardPreviewVideo` | **Không mở popup** — rê chuột sau `adultPreviewHoverDelayMs` (~300ms) phát `<video muted playsInline loop>` **inline đè lên poster** với crossfade 200ms | Hỗ trợ `viewport` (mặc định: card có tỷ lệ hiển thị >= 0.6 gần tâm màn hình nhất sau khi dừng cuộn ~250ms), `longpress`, hoặc `off` — phát **inline** | Focus sau ~400ms phát **inline** |

### 1.2 Runtime Frontend (`PreviewManager` & `CardPreviewVideo`)

- **`frontend/src/lib/use-card-preview.ts` (`PreviewManager`, `useCardPreview`):**
  - Đảm bảo tại mọi thời điểm toàn trang chỉ có **tối đa 1 preview** hoạt động (single-active coordinator).
  - Sử dụng Pointer Events (`onPointerEnter`, `onPointerLeave`, `onPointerDown`, `onPointerMove`, `onPointerUp`, `onPointerCancel`), `onFocus` / `onBlur`, và `IntersectionObserver` (chỉ đăng ký khi `mobileMode === "viewport"`).
  - Tự động vô hiệu hoá preview khi trình duyệt bật `prefers-reduced-motion: reduce`, `navigator.connection.saveData`, mạng chậm (`slow-2g`, `2g`, `3g`), hoặc tab bị ẩn (`visibilitychange`).
  - Vùng nút hành động (`[data-no-preview="true"]`, ví dụ nút Thích / Lưu ở `AdultVideoCard`) không kích hoạt nhầm preview.
- **`frontend/src/components/movie/CardPreviewVideo.tsx`:**
  - Chỉ gắn `<video>` (hoặc `<iframe>` cho trailer YouTube ở popup trang chủ) **sau khi** card active.
  - Khi dừng phát: gọi `video.pause()`, xoá các `<source>` con và `video.removeAttribute("src")`, gọi `video.load()` để giải phóng buffer ngay lập tức (`pause + removeAttribute('src') + load`).
  - Chỉ crossfade (`opacity-100`, 200ms) khi nhận sự kiện `playing`; lỗi phát `<video>` hoặc `<source>` tự động lùi về poster tĩnh (`CLS = 0`).
  - Hỗ trợ thanh tiến trình mảnh ở đáy card khi bật.

### 1.3 Pipeline Worker (`worker/`) & Lưu trữ Cloudflare R2

- **Schema & Trạng thái (`backend/src/main/resources/db/adult/migration/V3__adult_preview_status.sql`):**
  - Thêm các cột trên `adult_videos`: `preview_status` (`NONE | QUEUED | PROCESSING | READY | FAILED`), `preview_duration_ms`, `preview_updated_at`, `preview_webm_url`.
  - Thêm `job_kind` (`FULL_UPLOAD | PREVIEW_ONLY`) và `source_url` trên `adult_transcode_jobs`.
- **FFmpeg Pipeline (`worker/src/ffmpeg-pipeline.mjs`):**
  - Hàm `buildMutedPreviewFfmpegArgs` & `generateMutedPreview`: xuất `.mp4` không tiếng (`-an -map_metadata -1 -map_chapters -1 -c:v libx264 -profile:v baseline -pix_fmt yuv420p -preset veryfast -crf 28 -movflags +faststart`), lọc `scale={maxWidth}:-2` + `fps=24`, điểm bắt đầu mặc định ~20% thời lượng (hoặc ghép 4 đoạn 1.2s tại `15%/35%/55%/75%` khi bật `reelMode`).
  - Tự động nén lại (tối đa 3 bước CRF/bitrate) để giữ dung lượng mục tiêu `<= 600 KB`; tùy chọn xuất thêm `.webm` (`libvpx-vp9`).
  - `processPreviewOnlyJob` xử lý riêng job `PREVIEW_ONLY` từ R2 `sourceKey` hoặc URL ngoài hợp lệ (`assertSafePublicHttpUrl` chặn localhost / private RFC1918 / link-local IMDS / CGNAT; `-protocol_whitelist http,https,tcp,tls` cho nguồn remote và `file,pipe` cho tệp cục bộ; timeout `90_000ms`).
  - `worker/src/worker.mjs` (`executeWorkerJob`): định tuyến `PREVIEW_ONLY` vs `FULL_UPLOAD`, đồng thời flatten `durationSec`, `width`, `height`, `orientation`, `hlsPrefix` gửi về Backend `/complete`.
- **Upload R2 & Cache (`worker/src/sigv4.mjs`, `backend/.../R2S3Client.java`):**
  - Key chuẩn hóa: `previews/{videoId}/{contentHash12}.mp4` (và `.webm` nếu bật).
  - Header upload R2: `Cache-Control: public, max-age=31536000, immutable`.
- **Bảo mật Playback (`backend/.../AdultPlaybackService.java`, `AdultDiscoveryService.java`):**
  - Video `visibility = PRIVATE_AGE_18` không trả `previewUrl` công khai khi chưa xác minh đủ 18 tuổi.
  - `AdultPlaybackService.getPlaybackInfo` chỉ trả `previewUrl` khi có URL thực tế và `previewStatus` không ở trạng thái `QUEUED`, `PROCESSING`, `FAILED`.
  - Nguồn `.m3u8` ngoài bị chặn ở cả Frontend Admin, `AdultModerationService.regeneratePreview`, `startPreviewBackfill` và Worker nếu chưa bật `adultPreviewGenerateFromM3u8`.

---

## 2. Cấu hình trong Admin (`/cms`)

### 2.1 Trang chủ (Giao diện & Chủ đề — `AppearanceThemePanel.tsx` / `AdminStudioModels.ThemeStylingConfig`)

- `enableHoverPreview`: Bật/tắt toàn bộ preview thẻ phim trang chủ.
- `previewDesktopEnabled`: Bật/tắt popup khi rê chuột Desktop.
- `previewMobileEnabled` + `previewMobilePopupMode`:
  - `tap` (mặc định): Chạm thẻ mở popup và phát video ngay trong popup.
  - `longpress`: Nhấn giữ để mở popup, chạm nhanh mở trang phim.
  - `off`: Tắt popup trên Mobile.
- `previewTvEnabled`: Bật/tắt mở popup khi focus bằng D-pad (~400ms).
- `previewAutoplayTrailer`: Tự phát trailer/preview trong popup.
- `previewProgressBar`: Hiện thanh tiến trình mảnh.
- `previewHoverDelayMs` / `previewLongPressMs`: Tinh chỉnh độ trễ phản hồi.

### 2.2 Khu `/phim18` (`AdultSettingsPanel.tsx` / `AdultSettingsService`)

- `adultPreviewEnabled`: Công tắc tổng `/phim18` (độc lập với trang chủ).
- `adultPreviewDesktopEnabled`: Phát inline khi rê chuột Desktop.
- `adultPreviewMobileMode`: `viewport` (mặc định) | `longpress` | `off`.
- `adultPreviewTvEnabled`: Focus TV D-pad (~400ms).
- `adultPreviewHoverDelayMs` (`150–2000`, mặc định `300`) & `adultPreviewLongPressMs` (`250–1200`, mặc định `500`).
- `adultPreviewDurationSec` (`3–6s`, mặc định `4`) & `adultPreviewMaxWidth` (`360–720px`, mặc định `480`).
- `adultPreviewReelMode` (mặc định `false`): Bật để ghép 4 đoạn 1.2s tại `15%/35%/55%/75%`.
- `adultPreviewGenerateWebm` (mặc định `false`): Sinh thêm bản `.webm`.
- `adultPreviewGenerateFromM3u8` (mặc định `false`): Chỉ bật khi muốn cắt preview từ `hlsMasterUrl` (`.m3u8`) bên ngoài cho video không có `rawKey`.
- `adultPreviewLocalFfmpegFallback` (mặc định `true`): Cho phép Backend chạy `ffmpeg` cục bộ (timeout 90s) khi Worker rời chưa bật.
- `adultPreviewProgressBar` (mặc định `true`): Hiện thanh tiến trình mảnh ở đáy card.

---

## 3. Quản lý & Chạy Backfill trong Admin

### 3.1 API Admin (`/api/v1/admin/v2/adult`)

| Endpoint | Phương thức | Mục đích |
| :--- | :--- | :--- |
| `/videos/{id}/preview/regenerate` | `POST` | Xếp hàng job `PREVIEW_ONLY` tạo lại preview cho 1 video (`previewStatus = QUEUED`) |
| `/videos/preview/bulk-regenerate` | `POST` | Tạo lại hàng loạt theo `{ videoIds: number[] }` |
| `/videos/{id}/preview/upload` | `POST` (`multipart/form-data`) | Tải lên thủ công tệp `.mp4` / `.webm` (`<= 5MB`), upload R2 `previews/{id}/{hash}.*` với `Cache-Control: immutable` và cập nhật `READY` ngay |
| `/previews/backfill` | `POST` | Chạy Backfill theo lô (`{ limit, type, includeFailed, force, runLocally }`) |
| `/previews/backfill/status` | `GET` | Lấy tiến độ Backfill (`running`, `totalCandidates`, `enqueuedCount`, `processedLocallyCount`, `failedCount`, `skippedM3u8Count`, `skippedNoSourceCount`, `lastSummary`) |
| `/previews/backfill/stop` | `POST` | Gửi tín hiệu dừng Backfill |

### 3.2 Quy trình chạy Backfill an toàn

1. Vào **Admin -> Phim 18+ -> Cài đặt**, xác nhận `adultPreviewDurationSec`, `adultPreviewMaxWidth`, `adultPreviewReelMode`, và chỉ bật `Cắt preview từ .m3u8 ngoài` khi thực sự cần quét nguồn HLS ngoài.
2. Vào **Admin -> Phim 18+ -> Kho Video**, chọn `Chỉ video chưa có preview` và `Thử lại video FAILED` (nếu muốn quét lại video lỗi), rồi bấm **Backfill toàn bộ**.
3. Nếu đã có Worker (`worker/`), Worker sẽ tự poll job `PREVIEW_ONLY` và báo về `/complete`. Nếu chưa chạy Worker và bật `Fallback FFmpeg cục bộ`, Backend tự cắt ở thread nền với giới hạn 90s/video.
4. Nếu một video có sẵn clip ngắn muốn ghi đè nhanh, bấm xem/tải preview thủ công ở từng dòng để upload file MP4/WebM trực tiếp.

---

## 4. Kiểm thử tự động

- **Backend (Spring Boot / JUnit):**
  ```powershell
  Push-Location backend; .\mvnw.cmd -o test; Pop-Location
  ```
- **Worker (Node built-in test runner + FFmpeg):**
  ```powershell
  Push-Location worker; node --test tests/worker-pipeline.test.mjs; Pop-Location
  ```
- **Frontend (Typecheck, Lint, Build, Playwright E2E trên Mock Backend):**
  ```powershell
  Push-Location frontend
  npx tsc --noEmit
  npx eslint .
  npm run build
  npx playwright test
  Pop-Location
  ```

---

## 5. Xử lý lỗi thường gặp

| Triệu chứng | Nguyên nhân phổ biến | Cách khắc phục |
| :--- | :--- | :--- |
| Hover trên `/phim18` hoặc Trang chủ không phát video | Thiết bị có `prefers-reduced-motion: reduce`, trình duyệt bật `Save-Data`, kết nối báo `2g/3g`, hoặc Admin đang tắt cờ trang tương ứng | Kiểm tra `Cài đặt` ở Trang chủ vs `/phim18`; kiểm tra DevTools Network Conditions (không đặt `Slow 3G`) và Accessibility `Reduce Motion` |
| Video báo lỗi CORS / không Seek được trên R2 | Bucket R2 chưa cấu hình CORS `GET, HEAD` và `ExposeHeaders: Content-Range, Accept-Ranges, Content-Length` cho tên miền web | Bổ sung rule CORS trên Cloudflare R2 cho origin web và cho phép header `Range` |
| Backfill báo `bỏ qua .m3u8` | Video chỉ có `hlsMasterUrl` ngoài (không có `rawKey`) trong khi `adultPreviewGenerateFromM3u8` đang tắt | Bật `Cắt preview từ .m3u8 ngoài` trong `AdultSettingsPanel` hoặc bấm tải lên clip thủ công cho video đó |
| Tạo preview trả lỗi URL nội bộ / private IP | `OutboundUrlGuard` (Backend) hoặc `assertSafePublicHttpUrl` (Worker) chặn URL trỏ về `127.0.0.1`, RFC1918, `169.254.x.x` để chống SSRF | Chỉ sử dụng domain công khai HTTPS/HTTP hợp lệ cho `hlsMasterUrl` |
| FFmpeg lỗi timeout / `ffmpeg thoat voi ma ...` | Nguồn video ngoài phản hồi chậm quá 90 giây hoặc `ffmpeg` chưa cài trên VPS/Worker | Kiểm tra `ffmpeg -version` & `ffprobe -version` trong môi trường chạy `worker/` hoặc Backend; tăng băng thông tới nguồn hoặc upload clip thủ công |
