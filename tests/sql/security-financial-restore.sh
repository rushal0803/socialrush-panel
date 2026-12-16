#!/usr/bin/env bash
set -euo pipefail
# Only the ephemeral PostgreSQL service in this CI job. No connection URLs or credentials accepted.
[[ "${GITHUB_ACTIONS:-}" == true ]]
container="${FIXTURE_POSTGRES_CONTAINER:-}"
[[ "$container" =~ ^[0-9a-f]{64}$ ]]
[[ "$(docker inspect --format '{{.Config.Image}}' "$container")" == postgres:17 ]]
source_db=security_rpc_fixture
restore_db=security_rpc_restore_fixture
psql_in() { docker exec -i "$container" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$1" "${@:2}"; }
[[ "$(psql_in "$source_db" -Atc 'select current_database()')" == "$source_db" ]]
[[ "$(psql_in postgres -Atc "select count(*) from pg_database where datname='security_rpc_restore_fixture'")" == 0 ]]
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
psql_in "$source_db" -At -f /dev/stdin < tests/sql/security-financial-restore.snapshot.sql > "$tmp/before"
docker exec "$container" pg_dump -U postgres -d "$source_db" --format=custom > "$tmp/financial.dump"
test -s "$tmp/financial.dump"
sha256sum "$tmp/financial.dump"
docker exec "$container" createdb -U postgres -T template0 "$restore_db"
docker exec -i "$container" pg_restore -U postgres -d "$restore_db" --exit-on-error --single-transaction < "$tmp/financial.dump"
psql_in "$restore_db" -At -f /dev/stdin < tests/sql/security-financial-restore.snapshot.sql > "$tmp/after"
cmp "$tmp/before" "$tmp/after" || { diff -u "$tmp/before" "$tmp/after"; exit 1; }
psql_in "$restore_db" -f /dev/stdin < tests/sql/security-financial-restore.verify.sql
psql_in "$restore_db" -At -f /dev/stdin < tests/sql/security-financial-restore.snapshot.sql > "$tmp/after-replay"
cmp "$tmp/before" "$tmp/after-replay"
# Negative control: a real grant must change the canonical snapshot, even if RLS still blocks rows.
# Transaction rolls back the synthetic grant before the final equality check.
{ printf 'BEGIN;\nGRANT SELECT ON billing_review.payment_claims TO anon;\n'; cat tests/sql/security-financial-restore.snapshot.sql; printf '\nROLLBACK;\n'; } | psql_in "$restore_db" -qAt -f /dev/stdin > "$tmp/changed"
# Compare the specific ACL and per-privilege lines, not command status output.
grep -Fqx 'table-access|billing_review|payment_claims|anon|SELECT|t' "$tmp/changed"
grep -Fqx 'table-access|billing_review|payment_claims|anon|SELECT|f' "$tmp/before"
psql_in "$restore_db" -At -f /dev/stdin < tests/sql/security-financial-restore.snapshot.sql > "$tmp/after-negative"
cmp "$tmp/before" "$tmp/after-negative"
echo 'PASS: normalized ACL defaults retain sensitivity to actual privilege drift'
echo 'PASS: synthetic financial dump/restore, row fingerprints, financial ACLs, indexes, triggers and post-restore replay'

# Execute the exact forward SQL artifact in a new synthetic database on the
# guarded CI container via its local socket. Do not alter the source fixture.
expand_db=socialrush_financial_expand_candidate
[[ "$(psql_in postgres -Atc "select count(*) from pg_database where datname='socialrush_financial_expand_candidate'")" == 0 ]]
docker exec "$container" createdb -U postgres -T template0 "$expand_db"
psql_in "$expand_db" -f /dev/stdin < tests/sql/financial-expand-candidate.setup.sql
sha256sum docs/release/sql/financial-session-wallet-refund-expand-REVIEW-ONLY.sql
psql_in "$expand_db" -f /dev/stdin < docs/release/sql/financial-session-wallet-refund-expand-REVIEW-ONLY.sql
psql_in "$expand_db" -f /dev/stdin < tests/sql/financial-expand-candidate.verify.sql
docker exec "$container" dropdb -U postgres "$expand_db"
