# Implementation Plan: Spec 011

1. Update `backend/src/main/java/com/rapphim/warehouse/adult/repo/AdultWarehouseStore.java` with `@EventListener(ApplicationReadyEvent.class)` `bootstrapDbFromJsonIfEmpty()` (chunks of 200 videos, batch categories, blocked hashes, banned terms, idempotent when `COUNT(*) > 0` or PG unavailable).
2. Upgrade `deploy/gcp_deploy.sh` (`--with-adult` + `.env` auto-detect, LF line endings, `POSTGRES_PASSWORD`/`ADULT_*` generation, seed empty `app-data`, override `app-data`/`pgdata`/`redisdata` permissions, `--ignore-pull-failures` + build `adult-worker`, `docker compose config -q`, Postgres/Redis health waits).
3. Normalize `deploy.sh` to LF line endings (`\n`) cleanly.
4. Update `deploy/README.md` with exact commands and checklist.
5. Add `backend/src/test/java/com/rapphim/warehouse/adult/Spec011DeployBootstrapTest.java` and run `bash -n`, `mvnw -o test`, `graphify update .`.
