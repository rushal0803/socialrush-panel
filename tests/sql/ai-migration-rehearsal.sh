#!/usr/bin/env bash
# Run only inside this dedicated GitHub Actions service job.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${AI_MIGRATION_REHEARSAL:-}" == 1 && "${PGPASSWORD:-}" == wallet_fixture_only ]] || { echo "REHEARSAL_REQUIRED"; exit 1; }
[[ "${REHEARSAL_PG_CONTAINER:-}" =~ ^[a-f0-9]{64}$ ]] || { echo "REHEARSAL_CONTAINER_REQUIRED"; exit 1; }
case "$(docker inspect --format '{{.Config.Image}}' "$REHEARSAL_PG_CONTAINER")" in postgres:16|postgres:17) ;; *) echo "REHEARSAL_IMAGE_REQUIRED"; exit 1;; esac
# Strip connection environment overrides. Fixed CI loopback, dedicated fixture credentials.
unset PGHOST PGHOSTADDR PGPORT PGDATABASE PGUSER PGSERVICE PGSERVICEFILE PGOPTIONS PGSSLMODE PGSSLROOTCERT PGPASSFILE
export PGCONNECT_TIMEOUT=5
export PGOPTIONS="-c statement_timeout=15000 -c lock_timeout=5000"
export LC_ALL=C
db=ai_migration_rehearsal
root=tests/sql
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
psql_db(){ local target=$1; shift; psql -X -qAt -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U postgres -d "$target" "$@"; }
pg_container(){ docker exec -i "$REHEARSAL_PG_CONTAINER" "$@"; }
schema_snapshot(){ pg_container pg_dump -U postgres --schema-only -n auth -n public "$1" | sed -E '/^\\(un)?restrict /d'; }
rows_snapshot(){ psql_db "$1" -v scope="$2" -f "$root/ai-migration-rehearsal.digest.sql"; }
[[ "$(psql_db "$db" -c 'select current_database()')" == "$db" ]] || exit 1
[[ "$(psql_db "$db" -c "select count(*) from pg_namespace where nspname in ('auth','socialrush_ai')")" == 0 ]] || { echo "REHEARSAL_NOT_EMPTY"; exit 1; }
echo "PostgreSQL $(psql_db "$db" -c 'show server_version')"
psql_db "$db" -f "$root/manual-wallet-review.integration.sql"
psql_db "$db" -f "$root/ai-migration-rehearsal.setup.sql"
schema_snapshot "$db" > "$work/baseline.schema"
rows_snapshot "$db" legacy > "$work/baseline.rows"
pg_container pg_dump -U postgres -Fc "$db" > "$work/baseline.dump"
# Prove all eight DDL files can execute and an intentional failure rolls back the transaction.
if psql_db "$db" --single-transaction -f "$root/ai-migration-rehearsal.install.sql" -c "do \$\$ begin raise exception 'REHEARSAL_INTENTIONAL_ROLLBACK';end \$\$;" > "$work/rollback.log" 2>&1; then
 echo "Expected intentional rollback"; exit 1
fi
grep -q 'ERROR:  REHEARSAL_INTENTIONAL_ROLLBACK' "$work/rollback.log" || { cat "$work/rollback.log"; exit 1; }
[[ "$(psql_db "$db" -c "select to_regnamespace('socialrush_ai') is null")" == t ]]
schema_snapshot "$db" > "$work/rollback.schema"
rows_snapshot "$db" legacy > "$work/rollback.rows"
diff -u "$work/baseline.schema" "$work/rollback.schema"
diff -u "$work/baseline.rows" "$work/rollback.rows"
echo "PASS: eight-file transactional migration rollback preserved legacy schema and rows"
# Commit additive DDL on the same disposable database.
psql_db "$db" --single-transaction -f "$root/ai-migration-rehearsal.install.sql"
psql_db "$db" -f "$root/ai-migration-rehearsal.verify.sql"
psql_db "$db" -f "$root/ai-migration-rehearsal.exercise.sql"
psql_db "$db" -f "$root/ai-migration-rehearsal.wallet.sql"
schema_snapshot "$db" > "$work/after.schema"
rows_snapshot "$db" legacy > "$work/after.rows"
diff -u "$work/baseline.schema" "$work/after.schema"
diff -u "$work/baseline.rows" "$work/after.rows"
echo "PASS: additive migration and all AI writes preserve existing wallet schema and data"
# Verify post-migration backup restored into a new database, no destructive overwrite.
rows_snapshot "$db" all > "$work/full.rows"
pg_container pg_dump -U postgres -Fc "$db" > "$work/full.dump"
pg_container createdb -U postgres ai_migration_restore
pg_container pg_restore -U postgres --exit-on-error --single-transaction -d ai_migration_restore < "$work/full.dump"
psql_db ai_migration_restore -f "$root/ai-migration-rehearsal.verify.sql"
rows_snapshot ai_migration_restore all > "$work/restored.rows"
diff -u "$work/full.rows" "$work/restored.rows"
echo "PASS: all legacy and AI relation fingerprints match restored backup"
# Verify pre-migration backup can be restored independently; never overwrite a live database.
pg_container createdb -U postgres ai_migration_baseline
pg_container pg_restore -U postgres --exit-on-error --single-transaction -d ai_migration_baseline < "$work/baseline.dump"
[[ "$(psql_db ai_migration_baseline -c "select to_regnamespace('socialrush_ai') is null")" == t ]]
schema_snapshot ai_migration_baseline > "$work/restored-baseline.schema"
rows_snapshot ai_migration_baseline legacy > "$work/restored-baseline.rows"
diff -u "$work/baseline.schema" "$work/restored-baseline.schema"
diff -u "$work/baseline.rows" "$work/restored-baseline.rows"
psql_db ai_migration_baseline -f "$root/ai-migration-rehearsal.wallet.sql"
echo "PASS: pre-migration backup restore and old wallet RPC"
echo "PASS: migration rehearsal complete; no hosted access"
