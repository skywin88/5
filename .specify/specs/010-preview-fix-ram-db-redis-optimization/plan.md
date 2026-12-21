# Implementation Plan: Spec 010

## Track 1: Worker FFmpeg & Backend Infra / PG / Redis (`worker/`, `backend/adult`, `docker-compose.adult.yml`, `deploy.sh`)
- `worker/src/ffmpeg-pipeline.mjs` + `worker/tests/worker-pipeline.test.mjs`: Add `-allowed_extensions ALL` for remote/m3u8 FFmpeg/FFprobe inputs and verify with `.m3u8` + `.jpg` segment test.
- `docker-compose.adult.yml` & `deploy.sh`: Raise Redis `mem_limit` to `384m`; auto-include `-f docker-compose.adult.yml` in `deploy.sh` when `RAPPHIM_ADULT_INFRA_ENABLED=true`.
- `V4__adult_perf_indexes.sql` + `AdultInfraConfig.java`: Resilient pool/timeout/Flyway handling (`initializationFailTimeout(-1)`, `leakDetectionThreshold(15000)`, `socketTimeout`, `statement_timeout`), add 5 missing composite indexes.
- `AdultWarehouseStore.java`, `AdultDiscoveryService.java`, `AdultR2SyncService.java`, `AdultModerationService.java`: Fix `syncVideoToDb` missing counters, delete-sync `blocked_hash`/`banned_term`, remove redundant `syncCategoryToDb` per video, batch R2 DB sync, pipeline Redis `snapshotActiveWatchers` + clean empty maps, add `-allowed_extensions ALL` + `putObjectFromFile`.
- `AdultWatchRoomService.java` & `SocialService.java`: Add `try/catch` Redis fallback in `acquireRedisSeatOrThrow`, add idle/empty room eviction in `sseScheduler`, cap emitters per member (`4`), clean empty `userEmitters` entries.

## Track 2: Backend Core RAM Streaming & Dead Code (`backend/.../web`, `service`)
- `AdultPlaybackService.java` + `AdultDiscoveryController.java`: Stream non-m3u8 R2/local segments (`StreamingResponseBody` / `FileSystemResource`) and enforce size limit before any fallback read.
- `PublicLayoutController.java` + `AdminMediaService.java`: Replace unbounded `BodyHandlers.ofByteArray()` with bounded `InputStream` reader (`readUpToLimit`), add `@PreDestroy` on `hlsWorker`.
- `MovieLogoCatalogService.java`, `CommunityForumService.java`, `TmdbService.java`, `AnimeHubService.java`: Striped `Object[256]` lock array, bounded `Caffeine` rate-limit map, skip disabled legacy `nguonc` provider.
- Delete 6 empty 0-byte `Sport*` files.

## Track 3: Frontend Preview Fix, RAM Streaming, Re-render & Lag Optimization (`frontend/`)
- Preview fixes: `movie-preview-cache.ts` (`/api/stream/clean-m3u8` -> `hls`), dynamic `import("hls.js")` in `CardPreviewVideo.tsx`, `AdultWatchClient.tsx`, `clip-ngan/page.tsx`, `AdultQueuePanel.tsx`.
- API routes RAM streaming: cap size & stream `rooms/[roomId]/chat/gif/route.ts`, `admin/[...path]/route.ts`, `hls-rules/route.ts`.
- Context/Render storms & SSE dedup: `ViewerSessionProvider.tsx` warning structural equality, split `AudioProgressContext` out of `AudioPlayerProvider.tsx`, singleton/shared notifications store for `Sidebar.tsx` + `MobileBottomNav.tsx` + `use-social-notifications.ts` with backoff reconnect, `MovieWatchClient.tsx` / `VideoPlayer.tsx` progress isolation, `proxy.ts` short IP check cache.
- Cleanup & CSS: `TitleLogoDisplay.tsx` bounded Map, `<video>` cleanup (`pause+removeAttribute('src')+load()`) in `useChapterThumbs.ts`/`AdultWatchClient.tsx`/`clip-ngan/page.tsx`/`AdultQueuePanel.tsx`, `role-unlock-audio.ts`, `globals.css` keyframe/mobile optimization, delete dead `animateHeroImageVideoShift` in `gsap-ui.ts`.
