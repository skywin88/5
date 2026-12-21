# Tasks: Spec 008

## Phase 1: Infra & Backend
- [x] Pass Adult Postgres/Redis/R2 env vars in `docker-compose.yml` + `docker-compose.prod.yml` cleanly alongside `docker-compose.adult.yml`, and fix `deploy.sh` (`worker` + `docker-compose.adult.yml`, remove missing `README.md`)
- [x] Optimize HikariCP + Lettuce timeouts in `AdultInfraConfig.java` and add `V2__adult_schema_perf.sql`
- [x] Remove CCCD/selfie upload & KYC viewer requirement (`AdultUploaderService`, `AdultUploaderController`, `AdminAdultController`, `AdultModerationService`)
- [x] Add public `hlsMasterUrl` fallback to `previewUrl` in `AdultDiscoveryService`
- [x] Add `payoutEnabled`, `payoutNotice`, and dynamic `r2AutoSyncEnabled`/schedule controls for `AdultR2SyncService` & `ShortDramaService` + tests

## Phase 2: Frontend
- [x] Fix `HeroBanner`, `HeroVideoBackdrop`, `hero-gsap.ts`, `hero-lucian.css` for seamless Mobile 16:9 height & FLIP transition of logo/content
- [x] Upgrade `AdultVideoCard` (+ `CardPreviewVideo`) to inline `xnhau.rip`-style hover/touch preview + compact 2-col mobile grid across `/phim18` pages
- [x] Remove CCCD upload/viewer UI from `/phim18/tai-khoan`, `/phim18/quy-dinh`, `AdultUploadersPanel`
- [x] Add Admin UI controls for Payout toggle/notice (`AdultSettingsPanel` + `AdultEarningsPayoutSection`) & R2/ShortDrama schedules (`AdultR2SyncPanel`, `ShortDramasPanel`)

## Phase 3: Verification
- [x] Validate `docker-compose.yml` & `docker-compose.prod.yml` YAML structure (`docker` CLI absent on host -> noted in Chưa kiểm)
- [x] `cd backend && ./mvnw -q -o test` (`Tests run: 283, Failures: 0, Errors: 0, Skipped: 0`)
- [x] `cd frontend && npx tsc --noEmit && npx eslint . && npm run build` (0 errors)
- [x] Parallel review (`code-reviewer` + `security-reviewer`) fixes applied & `graphify update .`
