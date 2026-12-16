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

# Synthetic bank receipts: separate blank database, no application tables.
bank_db=socialrush_bank_receipt_fixture
[[ "$(psql_in postgres -Atc "select count(*) from pg_database where datname='socialrush_bank_receipt_fixture'")" == 0 ]]
docker exec "$container" createdb -U postgres -T template0 "$bank_db"
psql_in "$bank_db" -f /dev/stdin < db/security-review/011_synthetic_bank_receipt_store.sql
psql_in "$bank_db" -f /dev/stdin < tests/sql/synthetic-bank-receipt-store.integration.sql
# Two independent connections compete for the same receipt across domains.
claim1="SET ROLE service_role; SELECT bank_receipt_fixture.claim_receipt('wallet','00000000-0000-4000-8000-000000000101','FIXTURE-UPI-001');"
claim2="SET ROLE service_role; SELECT bank_receipt_fixture.claim_receipt('order','00000000-0000-4000-8000-000000000102','FIXTURE-UPI-001');"
psql_in "$bank_db" -Atc "$claim1" > "$tmp/bank-claim-1" 2>&1 & a=$!
psql_in "$bank_db" -Atc "$claim2" > "$tmp/bank-claim-2" 2>&1 & b=$!
ra=0; rb=0; wait "$a" || ra=$?; wait "$b" || rb=$?
if [[ "$ra" -eq 0 && "$rb" -ne 0 ]]; then grep -q RECEIPT_ALREADY_CLAIMED "$tmp/bank-claim-2"
elif [[ "$rb" -eq 0 && "$ra" -ne 0 ]]; then grep -q RECEIPT_ALREADY_CLAIMED "$tmp/bank-claim-1"
else cat "$tmp/bank-claim-1" "$tmp/bank-claim-2"; exit 1; fi
[[ "$(psql_in "$bank_db" -Atc "select count(*) from bank_receipt_fixture.claims")" == 2 ]]
psql_in "$bank_db" -f /dev/stdin < db/security-review/012_synthetic_bank_settlement.sql
psql_in "$bank_db" -f /dev/stdin < tests/sql/synthetic-bank-settlement.integration.sql
# Reconnect and restore the durable synthetic state, including claim uniqueness.
bank_restore=socialrush_bank_receipt_restore_fixture
[[ "$(psql_in postgres -Atc "select count(*) from pg_database where datname='socialrush_bank_receipt_restore_fixture'")" == 0 ]]
docker exec "$container" pg_dump -U postgres -d "$bank_db" --format=custom > "$tmp/bank.dump"
docker exec "$container" createdb -U postgres -T template0 "$bank_restore"
docker exec -i "$container" pg_restore -U postgres -d "$bank_restore" --exit-on-error --single-transaction < "$tmp/bank.dump"
for tbl in batches receipts claims expectations accounts wallets payment_states settlements; do
  snapshot="select md5(coalesce(string_agg(to_jsonb(t)::text, '' order by to_jsonb(t)::text),'')) from bank_receipt_fixture.$tbl t"
  [[ "$(psql_in "$bank_db" -Atc "$snapshot")" == "$(psql_in "$bank_restore" -Atc "$snapshot")" ]]
done
[[ "$(psql_in "$bank_restore" -Atc "select count(*) from bank_receipt_fixture.claims")" == 4 ]]
docker exec "$container" dropdb -U postgres "$bank_restore"
docker exec "$container" dropdb -U postgres "$bank_db"
echo 'PASS: competing wallet/order receipt claims, durable receipt fingerprints and isolated restore'
