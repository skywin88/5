# Technical Plan: Spec 009

## 1. Track A — Backend Spring Boot & Flyway V3 (`backend-architect`)
- Schema V3 (`V3__adult_preview_status.sql`), `AdultDomainModels.java`, `AdultWarehouseStore.java`.
- Settings & Config (`AdminStudioModels.java`, `AdminStudioService.java`, `AdultSettingsService.java`, `PublicAdultConfigController.java`).
- Queue / FFmpeg / R2 (`R2S3Client.java`, `AdultWorkerService.java`, `AdultR2SyncService.java`, `AdultModerationService.java`, `AdminAdultController.java`, `AdultDiscoveryService.java`) + JUnit tests.

## 2. Track B — Worker FFmpeg Pipeline & R2 Cache-Control (`worker-engineer`)
- `worker/src/sigv4.mjs`: add optional `cacheControl` header to `uploadFileToR2` + `.webm` MIME.
- `worker/src/ffmpeg-pipeline.mjs` & `worker/src/worker.mjs`: configurable `durationSec`, `maxWidth`, `fps=24`, `crf=28` + `<= 600KB` adaptive pass, 4-segment reel concat option, optional `.webm`, SHA-256 `previews/{id}/{contentHash}.mp4` key + `Cache-Control: public, max-age=31536000, immutable`, plus `PREVIEW_ONLY` job support.
- `worker/tests/worker-pipeline.test.mjs` verification.

## 3. Track C — Frontend Hook, Popup/Inline Cards, Admin UI & Playwright (`frontend-developer`)
- Install `@playwright/test` in `frontend/package.json`.
- `use-card-preview.ts` (`PreviewManager` + `useCardPreview`), `CardPreviewVideo.tsx`, `MovieCard.tsx`, `MovieHoverPreview.tsx`, `AdultVideoCard.tsx`.
- Admin UI (`AppearanceThemePanel.tsx`, `AdultSettingsPanel.tsx`, `AdultVideosPanel.tsx`) + API types/clients (`admin-types.ts`, `adult-types.ts`, `adult-admin-api.ts`, `movie-preview-cache.ts`).
- `playwright.config.ts`, `tests/e2e/hover-preview.spec.ts`, and `PREVIEW.md`.
