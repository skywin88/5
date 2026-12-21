# Tasks: Spec 010

## Phase 1: Worker & Infra / Postgres / Redis
- [x] Pass `-allowed_extensions ALL` for remote `.m3u8` in `worker/src/ffmpeg-pipeline.mjs` & `AdultModerationService.java` + test `.jpg` HLS segment preview
- [x] Upgrade `docker-compose.adult.yml` (`redis mem_limit: 384m`), `deploy.sh` (compose adult flag when enabled), `AdultInfraConfig.java`, and add `V4__adult_perf_indexes.sql`
- [x] Fix `AdultWarehouseStore.syncVideoToDb` counters & delete-sync + remove per-video category write amplification + batch `AdultR2SyncService` + pipeline `snapshotActiveWatchers`
- [x] Add `AdultWatchRoomService` Redis fallback, idle room eviction, emitter cap + `SocialService` cleanup

## Phase 2: Backend Core Streaming, Bounded Maps & Cleanup
- [x] Stream segments in `AdultPlaybackService.serveStreamAsset` / `AdultDiscoveryController` + bounded stream readers in `PublicLayoutController.vastProxy` and `AdminMediaService.fetchImageWithSafeRedirects` + `putObjectFromFile` + `@PreDestroy`
- [x] Bound `keyLocks` (striped locks), `lastChatByUser` (Caffeine), guard disabled `nguonc`, delete 6 empty 0-byte `Sport*` files

## Phase 3: Frontend Preview, Memory, Render Storms & Lag Fixes
- [x] Fix `classifyPreviewVideoUrl` (`/api/stream/clean-m3u8` -> `hls`) + dynamic `import("hls.js")` in `CardPreviewVideo.tsx`, `AdultWatchClient.tsx`, `clip-ngan/page.tsx`, `AdultQueuePanel.tsx` + full `<video>` cleanup
- [x] Fix API route RAM buffering (`rooms/[roomId]/chat/gif`, `admin/[...path]`, `hls-rules`)
- [x] Eliminate global re-renders (`ViewerSessionProvider`, `AudioPlayerProvider`, `MovieWatchClient`/`VideoPlayer`) & duplicate `Sidebar`/`MobileBottomNav` SSE + `proxy.ts` IP cache
- [x] Cap `TitleLogoDisplay` caches, tidy `role-unlock-audio.ts`, optimize `globals.css` seasonal animations, remove dead `animateHeroImageVideoShift`

## Phase 4: Verification
- [x] Run Worker tests, Maven tests, Frontend `tsc`, `eslint`, `build`, Playwright E2E, and `graphify update .`
