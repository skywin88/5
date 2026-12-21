# Feature Specification: One-Command Disk Deploy (PostgreSQL + Redis + Worker) & Startup PG Backfill

- **Spec ID:** `011-auto-disk-deploy-pg-bootstrap`
- **Status:** `Completed`
- **Supersedes:** None (extends `010-preview-fix-ram-db-redis-optimization`)
- **Linked from:** `.specify/specs/INDEX.md`
- **Related Paths:** `deploy/gcp_deploy.sh`, `deploy/README.md`, `deploy.sh`, `backend/src/main/java/com/rapphim/warehouse/adult/repo/AdultWarehouseStore.java`, `backend/src/test/java/com/rapphim/warehouse/adult/Spec011DeployBootstrapTest.java`

## 1. Problem & Goal
- `deploy/gcp_deploy.sh` truoc day chi gan `${DATA_DIR}/app-data:/app/data` cho `backend`, khong ghep `docker-compose.adult.yml`, khong map `pgdata`/`redisdata` ra o Persistent Disk `${DATA_DIR}`, khong tu sinh `POSTGRES_PASSWORD`/`ADULT_*` secrets va se gap loi pull `adult-worker` khi dung `--prod-images`.
- Khi khoi dong lan dau voi `RAPPHIM_ADULT_INFRA_ENABLED=true` cung `backend/data/adult-warehouse.json` co san du lieu, PostgreSQL duoc Flyway (`V1..V4`) tao bang nhung chua tu dong bo san cac danh muc / video hien co tu JSON vao PG.

## 2. Requirements
- `FR-1`: Them co `--with-adult` (va tu nhan dien `RAPPHIM_ADULT_INFRA_ENABLED=true|1` trong `.env`) cho `deploy/gcp_deploy.sh` de tu dong:
  - Ghep `-f docker-compose.adult.yml`, tu sinh `POSTGRES_PASSWORD` (hex 24), `ADULT_GATE_SECRET`, `ADULT_KYC_ENCRYPTION_KEY`, `WORKER_SHARED_SECRET` (hex 32 >= 32 ky tu) neu con trong trong `.env`.
  - Seed `${DATA_DIR}/app-data` tu `backend/data/` neu `app-data` dang rong (khong ghi de du lieu da co, bo qua `*.tmp`).
  - Map ca `${DATA_DIR}/app-data:/app/data`, `${DATA_DIR}/pgdata:/var/lib/postgresql/data` (`chmod 700` + `chown` UID/GID user `postgres`), va `${DATA_DIR}/redisdata:/data` (`chown` UID/GID user `redis`) trong `docker-compose.override.yml`.
  - Khi dung `--prod-images --with-adult`, pull `dns backend web postgres redis` (`--ignore-pull-failures`) va chi build `adult-worker` (nho gon).
  - Chay `docker compose ... config -q` kiem tra cu phap truoc khi `up -d`; cho healthcheck ca `postgres` & `redis` khi bat adult infra; dam bao ca `deploy.sh` va `deploy/gcp_deploy.sh` dung chuan LF (`\n`).
- `FR-2`: `AdultWarehouseStore.bootstrapDbFromJsonIfEmpty()` lang nghe `ApplicationReadyEvent` (chay sau khi Flyway `V1..V4` xong): neu `adult_video` trong PostgreSQL dang `0` dong ma `adult-warehouse.json` co danh muc/video/hash/tu cam thi batch-sync sang PostgreSQL an toan theo lo 200 ban ghi (khong bao gio chan boot neu PG tam loi).
- `FR-3`: Cap nhat `deploy/README.md` kem huong dan `--with-adult`, R2 CORS va domain HTTPS.

## 3. Acceptance Criteria
- [x] `bash -n deploy/gcp_deploy.sh` va `bash -n deploy.sh` pass, ca 2 file thuan LF (`\r\n` = false).
- [x] `Spec011DeployBootstrapTest` pass; `.\mvnw.cmd -q -o test` xanh toan bo.
- [x] `spec.md`, `tasks.md`, `INDEX.md`, `graphify update .` duoc cap nhat.
