# Tasks: Spec 011

- [x] Add `AdultWarehouseStore.bootstrapDbFromJsonIfEmpty()` (`ApplicationReadyEvent`) for initial JSON -> PostgreSQL seed sync
- [x] Upgrade `deploy/gcp_deploy.sh` (`--with-adult`, auto-secrets, `app-data`+`pgdata`+`redisdata` disk mounts, `docker compose config -q`, LF endings) and ensure `deploy.sh` has LF endings
- [x] Update `deploy/README.md` with one-command `--with-adult` deployment steps
- [x] Add `Spec011DeployBootstrapTest.java` and run `bash -n` + full `mvnw -o test` + `graphify update .`
