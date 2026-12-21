# Feature Specification: Unified Hover Video Preview (Popup Trang chu + Inline /phim18 + Worker R2 + Backfill + Playwright)

- **Spec ID:** `009-hover-preview-popup-inline-backfill`
- **Status:** `Completed`
- **Related Paths:**
  - Worker FFmpeg/R2: `worker/src/sigv4.mjs`, `worker/src/ffmpeg-pipeline.mjs`, `worker/src/worker.mjs`, `worker/tests/worker-pipeline.test.mjs`
  - Backend: `V3__adult_preview_status.sql`, `AdultDomainModels.java`, `AdultWarehouseStore.java`, `AdminStudioModels.java`, `AdminStudioService.java`, `AdultSettingsService.java`, `PublicAdultConfigController.java`, `R2S3Client.java`, `AdultWorkerService.java`, `AdultR2SyncService.java`, `AdultModerationService.java`, `AdminAdultController.java`, `AdultDiscoveryService.java`
  - Frontend & E2E: `frontend/package.json`, `frontend/src/lib/use-card-preview.ts`, `CardPreviewVideo.tsx`, `MovieCard.tsx`, `MovieHoverPreview.tsx`, `AdultVideoCard.tsx`, `AppearanceThemePanel.tsx`, `AdultSettingsPanel.tsx`, `AdultVideosPanel.tsx`, `frontend/playwright.config.ts`, `frontend/tests/e2e/hover-preview.spec.ts`, `PREVIEW.md`

## 1. Problem & Goal
- Tach biet ro 2 che do xem truoc video va cho phep bat/tat doc lap trong Admin cho Trang chu vs `/phim18`:
  - **Trang chu (`MovieCard` + `MovieHoverPreview`):** Re chuot Desktop (~300ms) mo popup & phat trailer/video ngay trong popup; Mobile mac dinh **bam vao the mo popup & phat trong popup** (`tap | longpress | off`); TV D-pad focus 400ms.
  - **Trang `/phim18` (`AdultVideoCard`):** KHONG mo popup — re chuot PC phat inline de len poster; Mobile luot/dung giua man hinh (`viewport >= 0.6` sau `250ms`) hoac `longpress` `500ms` / `off` phat inline; TV focus `400ms`.
- Nang cap pipeline FFmpeg + R2 (`worker/` + `backend/`): sinh clip nhe (<= 600KB, `scale=maxWidth:-2,fps=24`, `-profile:v baseline -crf 28`, tuy chon reel 4 doan & `.webm`), luu tai `previews/{id}/{contentHash}.mp4` voi `Cache-Control: public, max-age=31536000, immutable`, theo doi `previewStatus` (`NONE/QUEUED/PROCESSING/READY/FAILED`), ho tro Backfill theo lo/resume, Regenerate, Upload thu cong trong Admin va chi cat `.m3u8` ngoai khi Admin bat co.
- Bo sung test Playwright (Desktop hover + Mobile emulation) va tai lieu `PREVIEW.md`.

## 2. Functional Requirements
- `FR-1`: Singleton `PreviewManager` + hook `useCardPreview` dung Pointer Events / Focus / IntersectionObserver, toi da 1 `<video>` preview tren toan trang, giai phong `pause() + removeAttribute('src') + load()`, tat khi `prefers-reduced-motion`, `saveData`, `slow-2g/2g/3g`, tab an.
- `FR-2`: Trang chu `MovieCard` ho tro `previewMobilePopupMode` (`tap` mac dinh / `longpress` / `off`), crossfade 200ms khi `playing`, thanh tien trinh manh tuy chon.
- `FR-3`: `/phim18` doc cau hinh doc lap (`adultPreviewEnabled`, `adultPreviewDesktopEnabled`, `adultPreviewMobileMode`, `adultPreviewTvEnabled`, `adultPreviewHoverDelayMs`, `adultPreviewDurationSec`, `adultPreviewMaxWidth`, `adultPreviewReelMode`, `adultPreviewGenerateWebm`, `adultPreviewGenerateFromM3u8`, `adultPreviewLocalFfmpegFallback`, `adultPreviewProgressBar`).
- `FR-4`: Worker & Backend ho tro `PREVIEW_ONLY` job, `V3__adult_preview_status.sql`, endpoint regenerate / bulk-regenerate / upload / backfill (+ progress status), `Cache-Control: immutable` tren R2 `previews/{id}/{hash}.mp4`.
- `FR-5`: Admin UI day du trong `AppearanceThemePanel`, `AdultSettingsPanel`, `AdultVideosPanel`; test Playwright + `PREVIEW.md`.

## 3. Security & Admin Control
- Video `PRIVATE_AGE_18` khong bao gio tra `previewUrl` cong khai trong discovery.
- Upload clip preview thu cong kiem tra MIME `mp4/webm` + dung luong an toan; moi endpoint Admin di qua RBAC + `AuditService`.
- Khong tu keo hang loat `.m3u8` ngoai khi `adultPreviewGenerateFromM3u8 = false`.

## 4. Acceptance Criteria
- [x] Trang chu Desktop hover & Mobile tap mo popup phat video; `/phim18` PC hover & Mobile viewport/longpress phat inline khong popup.
- [x] Worker + Backend tao & upload `previews/{id}/{hash}.mp4` voi `Cache-Control: immutable`, backfill theo lo co tien do.
- [x] Pass Maven test, Worker test, Frontend `tsc` + `eslint` + `next build`, Playwright E2E, va xuat `PREVIEW.md`.
