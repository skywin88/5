# Technical Plan: Spec 008

## 1. Track A — Infra, Deploy & Backend (`backend-architect`)
1. `docker-compose.yml` & `docker-compose.prod.yml`: truyen bien `RAPPHIM_ADULT_*`, `POSTGRES_*`, `REDIS_*`, `ADULT_*` vao `backend`; them service `postgres` & `redis` duoi `profiles: ["adult"]` kem `mem_limit` & healthcheck.
2. `AdultInfraConfig.java` & `V2__adult_schema_perf.sql`: toi uu HikariCP (`keepaliveTime`, `validationTimeout`, `reWriteBatchedInserts`), Lettuce timeout (`connect=3s`, `command=2s`), them composite index + bo `NOT NULL` tren cot CCCD cu.
3. Bo CCCD (`AdultUploaderService.java`, `AdultUploaderController.java`, `AdminAdultController.java`, `AdultModerationService.java`).
4. Fallback `hlsMasterUrl` cong khai cho `previewUrl` (`AdultDiscoveryService.java`).
5. Admin Payout & Dynamic R2 Schedules (`AdultSettingsService.java`, `AdultLeaderboardService.java`, `AdultR2SyncService.java`, `ShortDramaService.java`, `AdminShortDramaController.java`, `AdminAdultController.java`) + tests.

## 2. Track B1 — HeroBanner Smooth FLIP Animation (`frontend-developer`)
1. `HeroBanner.tsx`, `HeroVideoBackdrop.tsx`, `hero-gsap.ts`, `hero-lucian.css`: can chieu cao stage video 16:9 mobile va do FLIP `deltaY` keo muot logo + thong tin + CTA dong bo.

## 3. Track B2 — VuaPhimX Inline Preview, Mobile 2-Col & Admin UI (`frontend-developer`)
1. `AdultVideoCard.tsx`, `CardPreviewVideo.tsx`, `/phim18` grids (`page.tsx`, `AdultCatalogBrowser.tsx`, `da-luu`, `lich-su`, `tai-khoan`, `kenh/[handle]`).
2. Bo UI CCCD (`tai-khoan/page.tsx`, `quy-dinh/page.tsx`, `AdultUploadersPanel.tsx`, `AdultSettingsPanel.tsx`) + them UI Payout toggle/note (`AdultSettingsPanel.tsx`, `AdultEarningsPayoutSection.tsx`) + UI lich quet R2 (`AdultR2SyncPanel.tsx`, `ShortDramasPanel.tsx`).
