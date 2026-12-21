# Feature Specification: Audit Postgres/Redis/Deploy, Bo Duyet CCCD, Hero Video Transition, Inline Preview + Grid 2-Col Mobile & Admin Payout/R2 Cron

- **Spec ID:** `008-hero-preview-grid-payout-cron-cleanup`
- **Status:** `Verified`
- **Related Paths:**
  - Infra / Deploy: `docker-compose.yml`, `docker-compose.prod.yml`, `.env.example`
  - Backend: `AdultInfraConfig.java`, `V2__adult_schema_perf.sql`, `AdultUploaderService.java`, `AdultUploaderController.java`, `AdminAdultController.java`, `AdultDiscoveryService.java`, `AdultSettingsService.java`, `AdultLeaderboardService.java`, `AdultR2SyncService.java`, `ShortDramaService.java`, `AdminShortDramaController.java`
  - Frontend: `HeroBanner.tsx`, `HeroVideoBackdrop.tsx`, `hero-gsap.ts`, `AdultVideoCard.tsx`, `CardPreviewVideo.tsx`, `phim18/page.tsx`, `AdultCatalogBrowser.tsx`, `phim18/*/page.tsx`, `phim18/tai-khoan/page.tsx`, `AdultEarningsPayoutSection.tsx`, `AdultUploadersPanel.tsx`, `AdultSettingsPanel.tsx`, `AdultR2SyncPanel.tsx`, `ShortDramasPanel.tsx`

## 1. Problem & Goal
- Kiem tra va toi uu ha tang PostgreSQL (HikariCP, Flyway schema/index V2, Redis timeout + fallback an toan) cung nhu khac phuc xung dot khi deploy (`docker-compose.yml`, `docker-compose.prod.yml` thieu truyen bien `RAPPHIM_ADULT_INFRA_ENABLED`, `POSTGRES_*`, `REDIS_*`, `ADULT_R2_*` va thieu profile service `postgres`/`redis`).
- Loai bo hoan toan quy trinh nop/duyet anh CCCD & selfie khoi luong dang ky Uploader 18+ (user UI, Admin UI, va API upload).
- Sua hieu ung chuyen doi tu Anh sang Video tren Hero Banner (`HeroBanner.tsx`, `HeroVideoBackdrop.tsx`, `hero-gsap.ts`): keo muot dong bo toan bo logo, badge, mo ta, nut bam & thanh thumbnail cung khung video tren ca PC va Mobile.
- Nang cap VuaPhimX (`/phim18`): hien thi video preview truc tiep ben trong the phim khi re chuot (PC) hoac cham/dung luot (Mobile, tuong tu `xnhau.rip`), ho tro fallback stream R2 cong khai khi thieu `previewUrl`, va bo cuc grid 2 cot gon dep tren Mobile (`grid-cols-2`).
- Bo sung quyen Admin bat/tat va sua thong tin/thong bao Rut tien Uploader (`payoutEnabled`, `payoutNotice`, `minPayoutVnd`), dong thoi them cong tac bat/tat + tuy chinh lich quet tu dong R2 Class A cho ca `/phim18` (`AdultR2SyncService`) lan Phim Ngan trang chu (`ShortDramaService`).

## 2. Functional Requirements
- `FR-1`: **PostgreSQL, Redis & Deploy Conflict Fix:**
  - `docker-compose.yml` & `docker-compose.prod.yml` truyen day du 19 bien moi truong Postgres/Redis/R2/Worker vao `backend`; tranh xung dot voi `docker-compose.adult.yml` (nguon dinh nghia `postgres`, `redis`, `adult-worker`, `rapphim-pgdata`, `rapphim-redisdata`). `deploy.sh` dong bo them `worker` & `docker-compose.adult.yml`, bo tham chieu `README.md` khong ton tai.
  - `AdultInfraConfig.java` cau hinh Hikari `keepaliveTime`, `validationTimeout`, `reWriteBatchedInserts=true`, va `LettuceClientConfiguration` timeout (`connect=3s`, `command=2s`).
  - `V2__adult_schema_perf.sql` bo sung index truy van (`idx_adult_video_pub_type_views`, `idx_adult_video_status_views`) va dat `DEFAULT ''` / `DROP NOT NULL` an toan cho `uploader_application.id_doc_r2_key` & `selfie_r2_key`.
- `FR-2`: **Bo Duyet CCCD (Uploader Onboarding):**
  - `POST /api/v1/adult/uploader/apply` va `/uploader-apps` khong bat buoc `idDoc`/`selfie` hay `ADULT_KYC_ENCRYPTION_KEY`; chi yeu cau `fullName`, `email`, dong y dieu khoan, du 18 tuoi.
  - Xoa o tai anh CCCD/Selfie tren `/phim18/tai-khoan`, xoa nut "Xem anh xac minh" / modal CCCD tren Admin `AdultUploadersPanel`, cap nhat text `quy-dinh` & `AdultSettingsPanel`.
- `FR-3`: **Hero Banner Image -> Video Animation (PC & Mobile):**
  - Can chinh chieu cao video 16:9 tren Mobile khong de khoang den trong o giua.
  - Do FLIP `deltaY` thuc te cua khoi noi dung khi `isVideoPlaying` doi trang thai va chay GSAP keo muot logo + thong tin + nut bam dong bo voi backdrop/mask.
- `FR-4`: **VuaPhimX Inline Video Preview + Mobile 2-Column Compact Cards:**
  - `AdultDiscoveryService` tra ve `hlsMasterUrl` lam fallback `previewUrl` cho video `PUBLIC` (`!"PRIVATE_AGE_18"`) neu `previewUrl` trong.
  - `AdultVideoCard` phat `<CardPreviewVideo>` truc tiep trong khung anh thu nho khi hover (PC) hoac cham giu / dung luot giua man hinh (Mobile), kem layout `xnhau.rip` & luoi `grid-cols-2` tren Mobile.
- `FR-5`: **Admin Payout Toggle/Info & R2 Schedule Controls:**
  - `AdultSettings`: them `payoutEnabled`, `payoutNotice`, `r2AutoSyncEnabled`, `r2SyncScheduleMode`, `r2SyncHours`, `r2SyncIntervalMinutes`. Chan tao yeu cau rut tien khi `!payoutEnabled`.
  - `ShortDramaService`: them cau hinh lich quet luu ben vung (`autoSyncEnabled`, `scheduleMode`, `scheduleHours`, `intervalMinutes`) + endpoint `GET/PUT /api/v1/admin/v2/short-dramas/schedule`.

## 3. Security & Admin Control
- Private video `PRIVATE_AGE_18` khong lo `hlsMasterUrl` ra public preview.
- Admin endpoints bao ve boi `AdminAuthService` RBAC + ghi `AuditService`.
- Payout bi chan o backend khi `payoutEnabled = false`.

## 4. Acceptance Criteria
- [ ] `docker compose config` & `docker compose -f docker-compose.prod.yml config` hop le.
- [ ] Dang ky Uploader khong can CCCD/selfie thanh cong Backend & Frontend.
- [ ] HeroBanner chuyen Anh <-> Video keo muot toan bo logo + text + CTA, khong lo khoang den giua.
- [ ] The phim `/phim18` phat preview inline PC & Mobile, luoi Mobile 2 cot gon dep.
- [ ] Admin bat/tat & sua thong tin Rut tien, bat/tat & doi lich cao R2 ca Phim 18+ & Phim Ngan.
- [ ] `./mvnw -q -o test` & `npx tsc --noEmit && npx eslint . && npm run build` pass.
