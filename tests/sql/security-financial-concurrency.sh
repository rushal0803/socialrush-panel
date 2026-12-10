#!/usr/bin/env bash
set -euo pipefail
# Fixed local disposable CI database; never accepts a remote connection string.
export PGCONNECT_TIMEOUT=5
export PGOPTIONS='-c statement_timeout=15000 -c lock_timeout=10000'
unset PGHOST PGHOSTADDR PGDATABASE PGUSER PGSERVICE PGSERVICEFILE
PSQL=(psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 5432 -U postgres -d security_rpc_fixture)
test "$("${PSQL[@]}" -Atc 'select current_database()')" = security_rpc_fixture
"${PSQL[@]}" -f tests/sql/security-financial-concurrency.setup.sql
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
run() { "${PSQL[@]}" -Atc "SET ROLE service_role; $1"; }
# Two independent connections compete for the same subscription.
run "SELECT billing_review.settle_subscription('00000000-0000-4000-8000-000000000312','razorpay','race-sub-order-2','race-sub-payment','race-sub-event',99900,'INR')" >"$tmp/s1" 2>&1 & a=$!
run "SELECT billing_review.settle_subscription('00000000-0000-4000-8000-000000000312','razorpay','race-sub-order-2','race-sub-payment','race-sub-event',99900,'INR')" >"$tmp/s2" 2>&1 & b=$!
wait "$a"; wait "$b"
test "$(grep -hx 'settled' "$tmp"/s* | wc -l)" -eq 1
test "$(grep -hx 'duplicate' "$tmp"/s* | wc -l)" -eq 1
# Same provider/payment across wallet and subscription: exactly one wins.
run "SELECT billing_review.settle_wallet('race-wallet-order','race-global-payment','razorpay',10000,'INR')" >"$tmp/w" 2>&1 & a=$!
run "SELECT billing_review.settle_subscription('00000000-0000-4000-8000-000000000311','razorpay','race-sub-order-1','race-global-payment','race-global-event',10000,'INR')" >"$tmp/i" 2>&1 & b=$!
wa=0; wb=0; wait "$a" || wa=$?; wait "$b" || wb=$?
if [[ "$wa" -eq 0 && "$wb" -ne 0 ]]; then grep -q GLOBAL_PAYMENT_CONFLICT "$tmp/i"; elif [[ "$wa" -ne 0 && "$wb" -eq 0 ]]; then grep -q GLOBAL_PAYMENT_CONFLICT "$tmp/w"; else cat "$tmp/w" "$tmp/i"; exit 1; fi
# Workers race to claim one persisted refund operation. Only one may own it.
run "SELECT billing_review.claim_refund_recovery('00000000-0000-4000-8000-000000000411','00000000-0000-4000-8000-000000000511',300)" >"$tmp/r1" 2>&1 & a=$!
run "SELECT billing_review.claim_refund_recovery('00000000-0000-4000-8000-000000000411','00000000-0000-4000-8000-000000000512',300)" >"$tmp/r2" 2>&1 & b=$!
wait "$a"; wait "$b"
test "$(grep -hx 't' "$tmp"/r* | wc -l)" -eq 1
test "$(grep -hx 'f' "$tmp"/r* | wc -l)" -eq 1
"${PSQL[@]}" -f tests/sql/security-financial-concurrency.assert.sql
echo 'PASS: independent PostgreSQL connections, global capture identity, fenced refund recovery'
"${PSQL[@]}" -f tests/sql/security-direct-capture.integration.sql
"${PSQL[@]}" -f tests/sql/security-manual-checkout.integration.sql
"${PSQL[@]}" -f tests/sql/security-admin-financial.integration.sql
"${PSQL[@]}" -f tests/sql/security-reward-trigger.integration.sql
