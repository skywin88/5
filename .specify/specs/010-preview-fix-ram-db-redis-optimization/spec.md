# Feature Specification: Preview Fix, RAM/OOM Streaming, DB/Redis Optimization & Dead Code Cleanup

- **Spec ID:** `010-preview-fix-ram-db-redis-optimization`
- **Status:** `Completed`
- **Related Paths:**
  - Infra / Deploy / SQL: `docker-compose.adult.yml`, `deploy.sh`, `backend/src/main/java/com/rapphim/warehouse/adult/config/AdultInfraConfig.java`, `backend/src/main/resources/db/adult/migration/V4__adult_perf_indexes.sql`
  - Worker & Backend Preview/Memory/Redis/PG: `worker/src/ffmpeg-pipeline.mjs`, `worker/tests/worker-pipeline.test.mjs`, `backend/.../AdultWarehouseStore.java`, `AdultDiscoveryService.java`, `AdultModerationService.java`, `AdultPlaybackService.java`, `AdultR2SyncService.java`, `AdultWatchRoomService.java`, `SocialService.java`, `PublicLayoutController.java`, `AdminMediaService.java`, `MovieLogoCatalogService.java`, `CommunityForumService.java`, `TmdbService.java`, `AnimeHubService.java`
  - Frontend Preview / RAM / Re-render / Dead Code: `frontend/src/lib/movie-preview-cache.ts`, `CardPreviewVideo.tsx`, `src/app/api/rooms/[roomId]/chat/gif/route.ts`, `src/app/api/admin/[...path]/route.ts`, `src/app/api/admin/hls-rules/route.ts`, `ViewerSessionProvider.tsx`, `AudioPlayerProvider.tsx`, `Sidebar.tsx`, `MobileBottomNav.tsx`, `use-social-notifications.ts`, `MovieWatchClient.tsx`, `VideoPlayer.tsx`, `proxy.ts`, `TitleLogoDisplay.tsx`, `useChapterThumbs.ts`, `AdultWatchClient.tsx`, `clip-ngan/page.tsx`, `AdultQueuePanel.tsx`, `globals.css`, `gsap-ui.ts`

## 1. Problem & Goal
- Khac phuc triet de nguyen nhan Preview Video khong chay ngoai thuc te (`phimngan` `clean-m3u8` bi nhan nham `mp4`, FFmpeg thieu `-allowed_extensions ALL` cho segment `.jpg`, thieu fallback an toan / huong dan CORS).
- Loai bo cac diem gay OOM / tran RAM / nghen I/O Backend & Frontend (buffering 25MB `byte[]` / `arrayBuffer()`, thieu evict `liveRooms`, map/list vo han, heartbeat ghi full JSON 1.7MB, thieu fallback Redis `acquireRedisSeatOrThrow`, bao re-render 25s/4Hz & double SSE).
- Dong bo `syncVideoToDb` (`view_count`, `like_count`, `dislike_count`, `comment_count`), bo sung index PostgreSQL (`V4`), bao ve boot khoi PG down, cap nhat `deploy.sh` & Redis headroom, xoa dead code.

## 2. Requirements
- `FR-1 (Preview Video)`: `classifyPreviewVideoUrl` nhan `/api/stream/clean-m3u8` la `hls`; Worker FFmpeg & Backend local backfill truyen `-allowed_extensions ALL` cho nguon remote `.m3u8` co segment `.jpg`; `CardPreviewVideo` chuyen sang dynamic `import("hls.js")`.
- `FR-2 (PG & Redis)`: `V4__adult_perf_indexes.sql`, `syncVideoToDb` update du counters, `deleteBlockedHash`/`deleteBannedTerm` xoa DB, throttle heartbeat flush JSON/DB, Redis `acquireRedisSeatOrThrow` co fallback in-memory, `snapshotActiveWatchers` dung pipeline, `AdultInfraConfig` khong chan boot `/phimhay` khi PG loi (`initializationFailTimeout(-1)` + fallback an toan), `deploy.sh` ho tro kem `docker-compose.adult.yml` khi bat co, Redis `mem_limit: 384m`.
- `FR-3 (Backend RAM & Cleanup)`: Stream segment thay vi 25MB `byte[]`, bounded stream cho `vastProxy` & `fetchImageWithSafeRedirects`, `putObjectFromFile` o `uploadAdminAssetsToR2`, evict `liveRooms` + gioi han SSE emitter trong `AdultWatchRoomService`, fix unbounded maps (`keyLocks`, `lastChatByUser`, `inMemoryPresence`, `userEmitters`), `@PreDestroy` `hlsWorker`, xoa 6 file 0-byte `Sport*`.
- `FR-4 (Frontend RAM & Lag)`: Cap size + stream o `rooms/[roomId]/chat/gif`, `admin/[...path]`, `hls-rules`; chong re-render thua o `ViewerSessionProvider`, `AudioPlayerProvider`, `MovieWatchClient`/`VideoPlayer`; gop `Sidebar`+`MobileBottomNav` SSE ve 1 ket noi; cache ngan `checkIpBlocked` trong `proxy.ts`; sua `useChapterThumbs`/`AdultWatchClient`/cleanup `<video>` + cap `TitleLogoDisplay` + toi uu CSS `globals.css` + xoa dead helper `animateHeroImageVideoShift`.

## 3. Acceptance Criteria
- [x] Pass `node --test tests/worker-pipeline.test.mjs` (bao gom test `.m3u8` voi segment `.jpg`).
- [x] Pass `.\mvnw.cmd -q -o test` (bao gom unit/integration test cho `V4`, `syncVideoToDb` counters, Redis fallback, streaming proxy, eviction).
- [x] Pass `npx tsc --noEmit`, `npx eslint .`, `npm run build`, `npx playwright test`.
- [x] Chay `graphify update .` sau khi hoan tat.
