# Tasks: Spec 009

## Phase 1: Backend & Worker
- [x] Add V3 SQL migration & `AdultVideoRecord` preview status fields (`previewStatus`, `previewDurationMs`, `previewUpdatedAt`, `previewWebmUrl`)
- [x] Extend `ThemeStylingConfig` (Home popup config + `previewMobilePopupMode`) & `AdultSettings` (`/phim18` inline preview + worker FFmpeg settings) + `PublicAdultConfigController`
- [x] Implement `R2S3Client` `Cache-Control: immutable`, `AdultWorkerService` `PREVIEW_ONLY` jobs + retry/fallback, and Admin regenerate/bulk/upload/backfill endpoints
- [x] Upgrade `worker/src/{sigv4,ffmpeg-pipeline,worker}.mjs` & `worker-pipeline.test.mjs`

## Phase 2: Frontend & Admin UI
- [x] Create `use-card-preview.ts` (`PreviewManager` singleton) & enhance `CardPreviewVideo.tsx` (200ms crossfade, TV focus 400ms, 3g block, progress bar)
- [x] Update `MovieCard.tsx` + `MovieHoverPreview.tsx` (Desktop hover popup + Mobile `tap`/`longpress`/`off` popup)
- [x] Update `AdultVideoCard.tsx` (inline PC hover + Mobile `viewport`/`longpress`/`off` + TV focus using independent `/phim18` config)
- [x] Update `AppearanceThemePanel.tsx`, `AdultSettingsPanel.tsx`, and `AdultVideosPanel.tsx` (status badge, regenerate, bulk, manual upload + preview player, backfill progress)

## Phase 3: Tests & Documentation
- [x] Install `@playwright/test` and add `playwright.config.ts` + `tests/e2e/hover-preview.spec.ts`
- [x] Write `PREVIEW.md`
- [x] Run Maven tests, Node worker tests, Frontend `tsc`/`eslint`/`build`, Playwright E2E, and `graphify update .`
